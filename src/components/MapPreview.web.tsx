import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type Ref,
} from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { buildMapHtml } from '@/components/map/buildMapHtml';
import { FALLBACK_LOCATION } from '@/lib/geo';
import type { LatLng, MapMarker, MapPolyline } from '@/lib/types';
import { colors, radius, typography } from '@/theme';

export type MapPreviewProps = {
  location?: LatLng | null;
  markers?: MapMarker[];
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

type IframeHandle = { contentWindow: Window | null };
type IframeProps = {
  ref?: Ref<IframeHandle>;
  srcDoc?: string;
  sandbox?: string;
  title?: string;
  onLoad?: () => void;
  style?: StyleProp<ViewStyle>;
};
type MapMessageEvent = { source?: unknown; data?: unknown };

const Iframe = 'iframe' as unknown as ComponentType<IframeProps>;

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

/** Versión web del mapa: el mismo HTML de Leaflet dentro de un iframe. */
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

  const iframeRef = useRef<IframeHandle | null>(null);
  const [ready, setReady] = useState(false);
  const lastSentRef = useRef<string | null>(null);
  const lastFocusRef = useRef<string | null>(null);
  const lastFitRef = useRef<number>(fitSignal ?? 0);
  const routeJson = useMemo(
    () => JSON.stringify({ markers: effectiveMarkers, polylines: effectivePolylines }),
    [effectiveMarkers, effectivePolylines],
  );

  const postToMap = (message: unknown) => {
    const frameWindow = iframeRef.current?.contentWindow;
    if (frameWindow) frameWindow.postMessage(message, '*');
  };

  useEffect(() => {
    const win = globalThis as unknown as {
      addEventListener?: (
        type: string,
        listener: (event: MapMessageEvent) => void,
      ) => void;
      removeEventListener?: (
        type: string,
        listener: (event: MapMessageEvent) => void,
      ) => void;
    };
    const handler = (event: MapMessageEvent) => {
      const frameWindow = iframeRef.current?.contentWindow;
      if (!frameWindow || event?.source !== frameWindow) return;
      let message = event?.data;
      if (typeof message === 'string') {
        try {
          message = JSON.parse(message);
        } catch {
          return;
        }
      }
      if (!message || typeof message !== 'object') return;
      const payload = message as { type?: unknown; id?: unknown };
      if (payload.type === 'ready') {
        setReady(true);
      } else if (payload.type === 'marker' && payload.id && onMarkerPress) {
        onMarkerPress(String(payload.id));
      }
    };
    win.addEventListener?.('message', handler);
    return () => win.removeEventListener?.('message', handler);
  }, [onMarkerPress]);

  useEffect(() => {
    if (!ready) return;
    if (lastSentRef.current === routeJson) return;
    lastSentRef.current = routeJson;
    postToMap({
      type: 'setRoute',
      markers: effectiveMarkers,
      polylines: effectivePolylines,
    });
  }, [effectiveMarkers, effectivePolylines, ready, routeJson]);

  useEffect(() => {
    if (!ready || !focusMarkerId) return;
    if (lastFocusRef.current === focusMarkerId) return;
    lastFocusRef.current = focusMarkerId;
    postToMap({ type: 'focusMarker', id: focusMarkerId });
  }, [focusMarkerId, ready]);

  useEffect(() => {
    if (!ready || fitSignal === undefined) return;
    if (lastFitRef.current === fitSignal) return;
    lastFitRef.current = fitSignal;
    postToMap({ type: 'fitAll' });
  }, [fitSignal, ready]);

  return (
    <View style={[styles.wrap, height != null ? { height } : styles.fill, style]}>
      <Iframe
        ref={iframeRef}
        srcDoc={html}
        sandbox="allow-scripts"
        title={label ?? 'Mapa de GeoTrack'}
        onLoad={() => {
          lastSentRef.current = null;
          setReady(true);
        }}
        style={[
          styles.frame,
          !interactive && ({ pointerEvents: 'none' } as ViewStyle),
        ]}
      />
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
    position: 'relative',
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  fill: {
    flex: 1,
  },
  frame: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    borderWidth: 0,
    backgroundColor: '#0a1628',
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
