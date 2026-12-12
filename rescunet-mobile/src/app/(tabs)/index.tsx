import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { ActionRequiredBanner } from '@/components/ActionRequiredBanner';
import { IncidentCard } from '@/components/IncidentCard';
import { LeafletMap, type LeafletMapHandle, type MapMarkerData } from '@/components/map/LeafletMap';
import { useApp } from '@/context/AppContext';
import { SEVERITIES, categoryOf } from '@/lib/categories';
import { MAP_ICON_PATHS } from '@/lib/mapIcons';
import type { LatLng } from '@/lib/types';
import { distanceKm, pinLatLng } from '@/lib/geo';
import { useTheme } from '@/theme/ThemeContext';

const RADIUS_KM = 10;
const CLOSE_ZOOM = 13;
const FOCUS_ZOOM = 15;
/** Pixels to shift a focused pin up so it sits above the detail card. */
const CARD_OFFSET = 140;
const LOCATE_TIMEOUT_MS = 8000;

export default function MapScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { pins, loading, error, refresh, userLocation, locationStatus, requestLocation, selectedPinId, setSelectedPinId, focusRequest } =
    useApp();
  const mapRef = useRef<LeafletMapHandle>(null);
  const centeredOnUser = useRef(false);
  const handledFocus = useRef(0);
  // Centre of the visible map; the 10 km circle and the count follow it as the user pans.
  const [mapCenter, setMapCenter] = useState<LatLng | null>(null);
  const selected = useMemo(() => pins.find((p) => p.id === selectedPinId) ?? null, [pins, selectedPinId]);
  // Cover the map until the first GPS fix (no world view first); give up after a few seconds.
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setGaveUp(true), LOCATE_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, []);
  const locating = !userLocation && !focusRequest && locationStatus !== 'denied' && !gaveUp;

  // Show the user's position straight away when the first GPS fix arrives (no fly-in).
  useEffect(() => {
    if (userLocation && !centeredOnUser.current && !focusRequest) {
      centeredOnUser.current = true;
      mapRef.current?.jumpTo(userLocation, CLOSE_ZOOM);
    }
  }, [userLocation, focusRequest]);

  // Focus requests coming from the Alerts / Profile tabs.
  // Waits for the pin to appear in the list (e.g. right after submitting).
  useEffect(() => {
    if (!focusRequest || focusRequest.at === handledFocus.current) return;
    const pin = pins.find((p) => p.id === focusRequest.id);
    const coord = pin && pinLatLng(pin);
    if (!coord) return;
    handledFocus.current = focusRequest.at;
    centeredOnUser.current = true;
    mapRef.current?.flyTo(coord, FOCUS_ZOOM, CARD_OFFSET);
  }, [focusRequest, pins]);

  // Active pins inside the circle, counted per severity (highest first).
  const nearby = useMemo(() => {
    if (!mapCenter) return null;
    const counts = new Map<string, number>();
    let total = 0;
    for (const p of pins) {
      // Pending pins still count: they stay until the requester confirms they are safe.
      if (p.status === 'resolved') continue;
      const c = pinLatLng(p);
      if (!c || distanceKm(mapCenter, c) > RADIUS_KM) continue;
      total++;
      counts.set(p.severity, (counts.get(p.severity) ?? 0) + 1);
    }
    const bySeverity = [...SEVERITIES]
      .reverse()
      .map((s) => ({ ...s, count: counts.get(s.value) ?? 0 }))
      .filter((s) => s.count > 0);
    return { total, bySeverity };
  }, [pins, mapCenter]);
  const total = nearby?.total ?? 0;
  const accent = total ? colors.danger : colors.success;

  const locate = async () => {
    const here = userLocation ?? (await requestLocation());
    if (here) mapRef.current?.flyTo(here, CLOSE_ZOOM);
  };

  const markers = useMemo<MapMarkerData[]>(
    () =>
      pins.flatMap((p) => {
        const c = pinLatLng(p);
        // Resolved emergencies leave the map (they stay in the requester's Profile history).
        if (!c || p.status === 'resolved') return [];
        const look = categoryOf(p.category);
        return [
          {
            id: p.id,
            ...c,
            color: look.color,
            icon: MAP_ICON_PATHS[look.icon],
            pulse: p.status === 'active' && p.severity === 'critical',
            pending: p.status === 'pending_confirmation',
            selected: p.id === selectedPinId,
          },
        ];
      }),
    [pins, selectedPinId],
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <LeafletMap
        ref={mapRef}
        initialCenter={userLocation}
        initialZoom={CLOSE_ZOOM}
        markers={markers}
        userLocation={userLocation}
        onMarkerPress={setSelectedPinId}
        onMapPress={() => setSelectedPinId(null)}
        radiusMeters={RADIUS_KM * 1000}
        onCenterChange={setMapCenter}
      />

      {locating ? (
        <View style={[StyleSheet.absoluteFill, styles.locating, { backgroundColor: colors.background }]} accessibilityLiveRegion="polite">
          <View style={[styles.locatingIcon, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <MaterialCommunityIcons name="crosshairs-gps" size={34} color={colors.primary} />
          </View>
          <Text style={{ color: colors.text, fontSize: 17, fontWeight: '800' }}>Finding your location…</Text>
          <Text style={{ color: colors.textMuted, fontSize: 13, textAlign: 'center', paddingHorizontal: 40 }}>
            Showing emergencies within {RADIUS_KM} km of you
          </Text>
          <ActivityIndicator color={colors.primary} style={{ marginTop: 6 }} />
        </View>
      ) : null}

      {/* HUD: live count inside the 10 km circle around the map centre, split by severity */}
      <View
        style={[styles.hud, { top: insets.top + 8, backgroundColor: colors.overlay, borderColor: colors.border }, locating && styles.hidden]}
        accessibilityLiveRegion="polite"
        accessibilityLabel={
          total
            ? `${total} active ${total === 1 ? 'emergency' : 'emergencies'} within ${RADIUS_KM} kilometres: ${nearby?.bySeverity
                .map((s) => `${s.count} ${s.label}`)
                .join(', ')}`
            : `No active emergencies within ${RADIUS_KM} kilometres`
        }
      >
        <View style={[styles.accent, { backgroundColor: accent }]} />
        <View style={styles.totalCol}>
          <Text style={[styles.totalNum, { color: accent }]}>{nearby ? total : '–'}</Text>
          <Text style={[styles.totalLabel, { color: colors.text }]}>{total ? 'ACTIVE' : 'ALL CLEAR'}</Text>
          <Text style={[styles.radius, { color: colors.textMuted }]}>within {RADIUS_KM} km</Text>
        </View>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <View style={styles.breakdown}>
          {total ? (
            nearby?.bySeverity.map((s) => (
              <View key={s.value} style={styles.sevRow}>
                <View style={[styles.sevDot, { backgroundColor: s.color }]} />
                <Text style={[styles.sevCount, { color: colors.text }]}>{s.count}</Text>
                <Text style={[styles.sevLabel, { color: colors.textMuted }]}>{s.label}</Text>
              </View>
            ))
          ) : (
            <View style={styles.sevRow}>
              <Ionicons name="shield-checkmark" size={18} color={colors.success} />
              <Text style={[styles.sevLabel, { color: colors.textMuted }]} numberOfLines={2}>
                No emergencies reported nearby
              </Text>
            </View>
          )}
        </View>
        <Pressable
          onPress={refresh}
          hitSlop={10}
          accessibilityLabel="Refresh incidents"
          style={[styles.refresh, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          {loading ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Ionicons name="refresh" size={18} color={colors.primary} />
          )}
        </Pressable>
      </View>

      <ActionRequiredBanner style={[styles.banner, { top: insets.top + 104 }]} />

      {error ? (
        <View style={[styles.error, { top: insets.top + 104, backgroundColor: colors.danger }]}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {selected ? null : (
      <Pressable
        onPress={locate}
        accessibilityLabel="Center on my location"
        style={[styles.fab, { backgroundColor: colors.surface, borderColor: colors.border, bottom: 24 }]}
      >
        <MaterialCommunityIcons name="crosshairs-gps" size={24} color={colors.primary} />
      </Pressable>
      )}

      {selected ? (
        <View style={styles.cardWrap}>
          <IncidentCard pin={selected} onClose={() => setSelectedPinId(null)} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  hud: {
    position: 'absolute',
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 84,
    paddingVertical: 10,
    paddingLeft: 18,
    paddingRight: 10,
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  accent: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 5 },
  totalCol: { alignItems: 'flex-start', minWidth: 74 },
  totalNum: { fontSize: 32, fontWeight: '900', lineHeight: 34 },
  totalLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  radius: { fontSize: 11, fontWeight: '600', marginTop: 1 },
  divider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', marginHorizontal: 14 },
  breakdown: { flex: 1, gap: 4, justifyContent: 'center' },
  sevRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sevDot: { width: 10, height: 10, borderRadius: 5 },
  sevCount: { fontSize: 15, fontWeight: '800', minWidth: 14 },
  sevLabel: { fontSize: 13, fontWeight: '600', flexShrink: 1 },
  refresh: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  error: { position: 'absolute', left: 12, right: 12, padding: 10, borderRadius: 12 },
  errorText: { color: '#fff', fontWeight: '600', textAlign: 'center' },
  fab: {
    position: 'absolute',
    right: 16,
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
  },
  banner: { position: 'absolute', left: 12, right: 12 },
  hidden: { display: 'none' },
  locating: { alignItems: 'center', justifyContent: 'center', gap: 8 },
  locatingIcon: { width: 72, height: 72, borderRadius: 36, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  cardWrap: { position: 'absolute', left: 12, right: 12, bottom: 12 },
});
