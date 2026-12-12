import { forwardRef, type ComponentType, type Ref, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Linking, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';
import type { LatLng } from '@/lib/types';
import { useTheme } from '@/theme/ThemeContext';
import { buildHtml } from './leafletHtml';

/**
 * Key-free map: Leaflet (embedded, no CDN) running in a WebView with OpenStreetMap
 * tiles. No Google Maps SDK is involved, so no API key on any platform.
 */
// react-native-webview 14 types its class as Component<WebViewProps & undefined>, which
// collapses to `never` under TS 6. Re-type it; runtime is unchanged.
type WebViewInstance = { injectJavaScript: (js: string) => void };
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewInstance> }>;

export interface MapMarkerData {
  id: string;
  latitude: number;
  longitude: number;
  color: string;
  /** SVG path (24×24 viewBox) drawn in white inside the pin. */
  icon: string;
  pulse?: boolean;
  selected?: boolean;
  resolved?: boolean;
  /** Shows a small amber hourglass: a helper marked it resolved, waiting for the requester. */
  pending?: boolean;
}

export interface LeafletMapHandle {
  /** Fly to a point. offsetY (px) shifts the point up the screen, e.g. above a bottom card. */
  flyTo: (c: LatLng, zoom?: number, offsetY?: number) => void;
  /** Show a point at once, without animation (e.g. the user's position when the map opens). */
  jumpTo: (c: LatLng, zoom?: number) => void;
}

interface Props {
  initialCenter?: LatLng | null;
  initialZoom?: number;
  markers?: MapMarkerData[];
  userLocation?: LatLng | null;
  /** A single draggable pin (Report screen). */
  pin?: LatLng | null;
  onMarkerPress?: (id: string) => void;
  onMapPress?: (c: LatLng) => void;
  onPinMove?: (c: LatLng) => void;
  /** Draws a circle of this radius (metres) around the map centre, which follows panning. */
  radiusMeters?: number;
  /** Map centre, reported while the map moves (throttled) and when it settles. */
  onCenterChange?: (c: LatLng) => void;
  style?: StyleProp<ViewStyle>;
}

type Inbound =
  | { type: 'ready' }
  | { type: 'marker'; id: string }
  | { type: 'press'; lat: number; lng: number }
  | { type: 'pinMove'; lat: number; lng: number }
  | { type: 'center'; lat: number; lng: number };

const WORLD: LatLng = { latitude: 20, longitude: 0 };

export const LeafletMap = forwardRef<LeafletMapHandle, Props>(function LeafletMap(
  { initialCenter, initialZoom, markers, userLocation, pin, onMarkerPress, onMapPress, onPinMove, radiusMeters, onCenterChange, style },
  ref,
) {
  const { scheme } = useTheme();
  const webRef = useRef<WebViewInstance>(null);
  const [ready, setReady] = useState(false);
  const dark = scheme === 'dark';
  const bg = dark ? '#1B1D22' : '#E8E6E1';

  // Build the page once; later changes are pushed in with injectJavaScript.
  const [html] = useState(() =>
    buildHtml(initialCenter ?? WORLD, initialCenter ? (initialZoom ?? 13) : 2, dark),
  );
  const source = useMemo(() => ({ html, baseUrl: 'https://rescunet.vercel.app/' }), [html]);

  const run = useCallback((js: string) => {
    webRef.current?.injectJavaScript(`try{${js}}catch(e){};true;`);
  }, []);

  // A move asked for before the page has loaded would be lost: keep the latest one and
  // apply it on "ready" (as an instant jump, since the user never saw the map elsewhere).
  const readyRef = useRef(false);
  const queuedView = useRef<{ c: LatLng; zoom?: number } | null>(null);
  const view = useCallback(
    (js: string, c: LatLng, zoom?: number) => {
      if (readyRef.current) run(js);
      else queuedView.current = { c, zoom };
    },
    [run],
  );

  useImperativeHandle(
    ref,
    () => ({
      flyTo: (c, zoom, offsetY) => view(`window.rn.flyTo(${c.latitude},${c.longitude},${zoom ?? 0},${offsetY ?? 0})`, c, zoom),
      jumpTo: (c, zoom) => view(`window.rn.jumpTo(${c.latitude},${c.longitude},${zoom ?? 0})`, c, zoom),
    }),
    [view],
  );

  useEffect(() => {
    if (ready) run(`window.rn.setDark(${dark})`);
  }, [ready, dark, run]);
  useEffect(() => {
    if (ready) run(`window.rn.setMarkers(${JSON.stringify(markers ?? [])})`);
  }, [ready, markers, run]);
  useEffect(() => {
    if (ready) run(`window.rn.setUser(${JSON.stringify(userLocation ?? null)})`);
  }, [ready, userLocation, run]);
  useEffect(() => {
    if (ready) run(`window.rn.setRadius(${radiusMeters ?? 0})`);
  }, [ready, radiusMeters, run]);
  useEffect(() => {
    if (ready) run(`window.rn.setPin(${JSON.stringify(pin ?? null)})`);
  }, [ready, pin, run]);

  const onMessage = (e: WebViewMessageEvent) => {
    let msg: Inbound;
    try {
      msg = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    if (msg.type === 'ready') {
      readyRef.current = true;
      const q = queuedView.current;
      queuedView.current = null;
      if (q) run(`window.rn.jumpTo(${q.c.latitude},${q.c.longitude},${q.zoom ?? 0})`);
      setReady(true);
    }
    else if (msg.type === 'marker') onMarkerPress?.(msg.id);
    else if (msg.type === 'press') onMapPress?.({ latitude: msg.lat, longitude: msg.lng });
    else if (msg.type === 'pinMove') onPinMove?.({ latitude: msg.lat, longitude: msg.lng });
    else if (msg.type === 'center') onCenterChange?.({ latitude: msg.lat, longitude: msg.lng });
  };

  return (
    <View style={[styles.wrap, { backgroundColor: bg }, style]}>
      <WebView
        ref={webRef}
        source={source}
        originWhitelist={['*']}
        onMessage={onMessage}
        // Identifies the app to tile servers, as the OSM tile usage policy requires.
        applicationNameForUserAgent="RescuNet/1.0 (+https://rescunet.vercel.app)"
        javaScriptEnabled
        domStorageEnabled
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        nestedScrollEnabled
        setSupportMultipleWindows={false}
        style={{ backgroundColor: bg }}
        // Attribution links open in the system browser, not inside the map.
        onShouldStartLoadWithRequest={(req: { url: string }) => {
          if (/^https?:/.test(req.url) && !req.url.startsWith('https://rescunet.vercel.app/')) {
            Linking.openURL(req.url);
            return false;
          }
          return true;
        }}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { flex: 1, overflow: 'hidden' },
});
