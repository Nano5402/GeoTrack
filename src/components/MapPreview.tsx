import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { WebView } from 'react-native-webview';

import { buildMapHtml } from '@/components/map/buildMapHtml';
import { FALLBACK_LOCATION } from '@/lib/geo';
import type { LatLng, MapMarker, MapPolyline } from '@/lib/types';
import { colors, radius, typography } from '@/theme';

// Los tipos de react-native-webview 14 no declaran ref; el componente real sí la
// acepta, así que lo tratamos como componente genérico con ref.
const NativeWebView = WebView as unknown as ComponentType<Record<string, unknown>>;

export type MapPreviewProps = {
  /** Punto único (vista de empleado / detalle). */
  location?: LatLng | null;
  /** Varios puntos (mapa del equipo del administrador). */
  markers?: MapMarker[];
  /** Líneas del recorrido diario (ruta completa por trabajador). */
  polylines?: MapPolyline[];
  label?: string;
  height?: number;
  interactive?: boolean;
  selectedMarkerId?: string | null;
  focusMarkerId?: string | null;
  fitSignal?: number;
  onMarkerPress?: (id: string) => void;
  style?: StyleProp<ViewStyle>;
};

function safeJsJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function normalizeMarkers(
  markers: MapMarker[] | undefined,
  location: LatLng | null | undefined,
  selectedMarkerId: string | null | undefined,
): MapMarker[] {
  if (markers !== undefined) {
    return markers.map((marker) => ({
      ...marker,
      selected: selectedMarkerId ? marker.id === selectedMarkerId : Boolean(marker.selected),
    }));
  }
  if (location) {
    return [
      {
        id: 'point',
        latitude: location.latitude,
        longitude: location.longitude,
        color: colors.primary,
        selected: Boolean(selectedMarkerId),
      },
    ];
  }
  return [];
}

/**
 * Mapa Leaflet dentro de un WebView (sin CDN, sin API key). En modo interactivo
 * permite arrastrar, hacer zoom y tocar marcadores; al actualizar los puntos no
 * recarga el mapa para no perder la posición donde el administrador lo dejó.
 */
export function MapPreview({
  location,
  markers,
  polylines,
  label,
  height,
  interactive = false,
  selectedMarkerId,
  focusMarkerId,
  fitSignal,
  onMarkerPress,
  style,
}: MapPreviewProps) {
  const effectiveMarkers = useMemo(
    () => normalizeMarkers(markers, location, selectedMarkerId),
    [location, markers, selectedMarkerId],
  );
  const effectivePolylines = useMemo(() => polylines ?? [], [polylines]);

  // El HTML inicial se construye una sola vez; los puntos se actualizan por JS.
  const [initial] = useState(() => {
    const first = effectiveMarkers[0] ?? effectivePolylines[0]?.points[0];
    return {
      markers: effectiveMarkers,
      polylines: effectivePolylines,
      center: first
        ? { latitude: first.latitude, longitude: first.longitude }
        : FALLBACK_LOCATION,
    };
  });

  const html = useMemo(
    () =>
      buildMapHtml({
        center: initial.center,
        markers: initial.markers,
        polylines: initial.polylines,
        interactive,
      }),
    [initial, interactive],
  );
  const source = useMemo(() => ({ html }), [html]);

  const webviewRef = useRef<{ injectJavaScript: (script: string) => void } | null>(
    null,
  );
  const [ready, setReady] = useState(false);
  const lastSentRef = useRef<string | null>(null);
  const lastFocusRef = useRef<string | null>(null);
  const lastFitRef = useRef<number>(fitSignal ?? 0);
  const routeJson = useMemo(
    () => JSON.stringify({ markers: effectiveMarkers, polylines: effectivePolylines }),
    [effectiveMarkers, effectivePolylines],
  );

  useEffect(() => {
    if (!ready) return;
    if (lastSentRef.current === routeJson) return;
    lastSentRef.current = routeJson;
    webviewRef.current?.injectJavaScript(
      `window.rondaSetRoute && window.rondaSetRoute(${safeJsJson(effectiveMarkers)}, ${safeJsJson(effectivePolylines)}); true;`,
    );
  }, [effectiveMarkers, effectivePolylines, ready, routeJson]);

  useEffect(() => {
    if (!ready || !focusMarkerId) return;
    if (lastFocusRef.current === focusMarkerId) return;
    lastFocusRef.current = focusMarkerId;
    webviewRef.current?.injectJavaScript(
      `window.rondaFocusMarker && window.rondaFocusMarker(${JSON.stringify(focusMarkerId)}); true;`,
    );
  }, [focusMarkerId, ready]);

  useEffect(() => {
    if (!ready || fitSignal === undefined) return;
    if (lastFitRef.current === fitSignal) return;
    lastFitRef.current = fitSignal;
    webviewRef.current?.injectJavaScript(
      'window.rondaFitAll && window.rondaFitAll(); true;',
    );
  }, [fitSignal, ready]);

  const handleMessage = (event: { nativeEvent: { data: string } }) => {
    try {
      const message = JSON.parse(event.nativeEvent.data) as {
        type?: string;
        id?: string;
      };
      if (message.type === 'ready') {
        setReady(true);
      } else if (message.type === 'marker' && message.id && onMarkerPress) {
        onMarkerPress(String(message.id));
      }
    } catch {
      // Mensajes no JSON se ignoran.
    }
  };

  return (
    <View style={[styles.wrap, height != null ? { height } : styles.fill, style]}>
      <View
        style={StyleSheet.absoluteFill}
        pointerEvents={interactive ? 'auto' : 'none'}
      >
        <NativeWebView
          ref={webviewRef}
          source={source}
          style={StyleSheet.absoluteFill}
          originWhitelist={['about:blank', 'data:*']}
          javaScriptEnabled
          domStorageEnabled
          scrollEnabled={false}
          bounces={false}
          overScrollMode="never"
          setSupportMultipleWindows={false}
          onShouldStartLoadWithRequest={(request: { url?: string }) => {
            const url = String(request?.url ?? '');
            return (
              !url ||
              url === 'about:blank' ||
              url.startsWith('about:') ||
              url.startsWith('data:')
            );
          }}
          onMessage={handleMessage}
          androidLayerType="hardware"
        />
      </View>
      {label ? (
        <View style={styles.badge} pointerEvents="none">
          <View style={styles.badgeDot} />
          <Text style={styles.badgeText}>{label}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  fill: {
    flex: 1,
  },
  badge: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: 'rgba(6, 13, 26, 0.82)',
  },
  badgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
  },
  badgeText: {
    color: colors.textSoft,
    fontSize: typography.tiny,
    fontWeight: '600',
  },
});
