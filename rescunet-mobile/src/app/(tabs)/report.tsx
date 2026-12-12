import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { MAP_ROUTE } from '@/lib/routes';
import { Ionicons } from '@expo/vector-icons';
import { LeafletMap, type LeafletMapHandle } from '@/components/map/LeafletMap';
import { Button, Card, Chip, Field, SectionLabel } from '@/components/ui';
import { useApp } from '@/context/AppContext';
import { useOwner } from '@/context/OwnerContext';
import { CATEGORIES, SEVERITIES } from '@/lib/categories';
import { timeAgo } from '@/lib/geo';
import { formatInternational } from '@/lib/phone';
import { searchPlaces, type PlaceSuggestion } from '@/lib/geocode';
import { clearDraft, loadDraft, saveDraft, type Draft } from '@/lib/storage';
import type { LatLng } from '@/lib/types';
import { useTheme } from '@/theme/ThemeContext';
import { useToast } from '@/components/Toast';

const EMPTY: Draft = {
  severity: 'high',
  category: 'medical',
  title: '',
  description: '',
  address: '',
  coords: null,
  updatedAt: '',
};

async function reverseGeocode(c: LatLng): Promise<string> {
  try {
    const [r] = await Location.reverseGeocodeAsync(c);
    if (!r) return '';
    return [r.name, r.street, r.district, r.city, r.region, r.country]
      .filter((v, i, a) => v && a.indexOf(v) === i)
      .join(', ');
  } catch {
    return '';
  }
}

export default function ReportScreen() {
  const { colors } = useTheme();
  const toast = useToast();
  const { profile } = useOwner();
  const { userLocation, requestLocation, submitReport, outbox, flushOutbox, discardOutboxItem, focusPin } =
    useApp();
  const mapRef = useRef<LeafletMapHandle>(null);
  const [ready, setReady] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const autoAddressDone = useRef(false);
  const mapCentered = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [locating, setLocating] = useState(false);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchAbort = useRef<AbortController | null>(null);

  // Cancel any pending address search when leaving the screen.
  useEffect(
    () => () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
      searchAbort.current?.abort();
    },
    [],
  );
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const update = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  // Restore the saved draft on first load.
  useEffect(() => {
    loadDraft().then((d) => {
      if (d) {
        setDraft({ ...EMPTY, ...d });
        setSavedAt(d.updatedAt || null);
      }
      setReady(true);
    });
  }, []);

  // Autosave the draft (incident fields only; contact details live in SecureStore).
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => {
      const stamped = { ...draft, updatedAt: new Date().toISOString() };
      saveDraft(stamped).then(() => setSavedAt(stamped.updatedAt));
    }, 600);
    return () => clearTimeout(t);
  }, [draft, ready]);

  const setPinLocation = useCallback(async (c: LatLng, recenter = false) => {
    update({ coords: c });
    if (recenter) mapRef.current?.flyTo(c, 16);
    const address = await reverseGeocode(c);
    if (address) update({ address });
  }, []);

  // Until the user places the pin, it follows the device GPS.
  const coords = draft.coords ?? userLocation;

  // Center the mini map the first time a location is known.
  useEffect(() => {
    if (coords && !mapCentered.current) {
      mapCentered.current = true;
      mapRef.current?.flyTo(coords, 16);
    }
  }, [coords]);

  // Fill the address from the auto-detected GPS position once, if still empty.
  useEffect(() => {
    if (!ready || draft.coords || draft.address || !userLocation || autoAddressDone.current) return;
    autoAddressDone.current = true;
    reverseGeocode(userLocation).then((address) => {
      if (address) setDraft((d) => (d.address || d.coords ? d : { ...d, address }));
    });
  }, [ready, draft.coords, draft.address, userLocation]);

  // Search-as-you-type: waits 400 ms after the last keystroke and drops stale requests.
  const onAddressChange = (address: string) => {
    update({ address });
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchAbort.current?.abort();
    if (address.trim().length < 3) {
      setSuggestions([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    searchTimer.current = setTimeout(async () => {
      const ctrl = new AbortController();
      searchAbort.current = ctrl;
      try {
        const results = await searchPlaces(address, coords, ctrl.signal);
        if (!ctrl.signal.aborted) setSuggestions(results);
      } catch {
        if (!ctrl.signal.aborted) setSuggestions([]);
      } finally {
        if (!ctrl.signal.aborted) setSearching(false);
      }
    }, 400);
  };

  const pickSuggestion = (s: PlaceSuggestion) => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchAbort.current?.abort();
    setSuggestions([]);
    setSearching(false);
    update({ address: s.label, coords: s.coords });
    mapRef.current?.flyTo(s.coords, 17);
    Keyboard.dismiss();
  };

  const useGps = async () => {
    setLocating(true);
    const here = (await requestLocation()) ?? userLocation;
    setLocating(false);
    if (here) setPinLocation(here, true);
    else toast.show({ kind: 'warning', title: 'Location unavailable', message: 'Allow location access, or tap the map to place the pin.' });
  };

  const resetForm = () => {
    autoAddressDone.current = false;
    setDraft(EMPTY);
    clearDraft();
    setSavedAt(null);
  };

  const submit = async () => {
    if (!profile) return;
    const problems = [
      !draft.title.trim() && 'a short summary',
      !coords && 'a location on the map',
    ].filter(Boolean);
    if (problems.length) return toast.show({ kind: 'info', title: 'Almost there', message: `Please add ${problems.join(' and ')}.` });

    const c = coords!;
    // The server links the pin to the verified owner, so only they can resolve it.

    setSubmitting(true);
    const result = await submitReport({
      severity: draft.severity,
      category: draft.category,
      title: draft.title.trim(),
      description: draft.description.trim(),
      address: draft.address.trim() || `${c.latitude.toFixed(5)}, ${c.longitude.toFixed(5)}`,
      location: { type: 'Point', coordinates: [c.longitude, c.latitude] },
    });
    setSubmitting(false);

    if (result.sent) {
      resetForm();
      focusPin(result.incident.id);
      toast.show({ kind: 'success', title: 'Help request sent', message: 'Your pin is live on the RescuNet map.' });
      router.navigate(MAP_ROUTE);
    } else if (result.queued) {
      resetForm();
      toast.show({ kind: 'warning', title: 'Saved offline', message: 'Your report is in the outbox. Send it when you are back online.' });
    } else {
      toast.show({ kind: 'error', title: 'Could not send', message: `${result.error} Your draft is kept so you can try again.` });
    }
  };

  const sendOutbox = async () => {
    const n = await flushOutbox();
    toast.show(n ? { kind: 'success', title: 'Sent', message: `${n} report${n === 1 ? '' : 's'} sent from the outbox.` } : { kind: 'warning', title: 'Still offline', message: 'Could not reach RescuNet. Try again later.' });
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        {outbox.length ? (
          <Card style={{ gap: 10, borderColor: colors.danger }}>
            <Text style={[styles.h2, { color: colors.text }]}>Outbox · {outbox.length} unsent</Text>
            {outbox.map((o) => (
              <View key={o.localId} style={styles.outboxRow}>
                <Text style={{ color: colors.text, flex: 1 }} numberOfLines={1}>
                  {o.incident.title} <Text style={{ color: colors.textMuted }}>({timeAgo(o.queuedAt)})</Text>
                </Text>
                <Pressable onPress={() => discardOutboxItem(o.localId)} hitSlop={8} accessibilityLabel="Discard">
                  <Ionicons name="trash-outline" size={18} color={colors.textMuted} />
                </Pressable>
              </View>
            ))}
            <Button title="Send now" icon="cloud-upload" onPress={sendOutbox} />
          </Card>
        ) : null}

        <SectionLabel>Severity</SectionLabel>
        <View style={styles.sevRow}>
          {SEVERITIES.map((s) => {
            const on = draft.severity === s.value;
            return (
              <Pressable
                key={s.value}
                onPress={() => update({ severity: s.value })}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                style={[
                  styles.sev,
                  { borderColor: on ? s.color : colors.border, backgroundColor: on ? s.color : colors.surface },
                ]}
              >
                <Text style={{ fontSize: 20 }}>{s.emoji}</Text>
                <Text style={[styles.sevText, { color: on ? '#fff' : colors.text }]}>{s.label}</Text>
              </Pressable>
            );
          })}
        </View>

        <SectionLabel>Category</SectionLabel>
        <View style={styles.wrap}>
          {CATEGORIES.map((c) => (
            <Chip key={c.value} label={c.label} mdiIcon={c.icon} color={c.color} selected={draft.category === c.value} onPress={() => update({ category: c.value })} />
          ))}
        </View>

        <Field label="Emergency summary" placeholder="e.g. Trapped on roof, medical distress" value={draft.title} onChangeText={(title) => update({ title })} maxLength={120} />
        <Field label="Details (optional)" placeholder="What happened, how many people, anything rescuers should know" maxLength={2000} value={draft.description} onChangeText={(description) => update({ description })} multiline />

        <Field
          label="Address / landmark"
          placeholder="Start typing an address or place…"
          value={draft.address}
          onChangeText={onAddressChange}
          autoCorrect={false}
        />
        {searching || suggestions.length ? (
          <View style={[styles.suggestBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {searching && !suggestions.length ? (
              <View style={styles.suggestRow}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={{ color: colors.textMuted }}>Searching…</Text>
              </View>
            ) : null}
            {suggestions.map((s, i) => (
              <Pressable
                key={s.id + i}
                onPress={() => pickSuggestion(s)}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.suggestRow,
                  i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                  pressed && { backgroundColor: colors.surfaceAlt },
                ]}
              >
                <Ionicons name="location-outline" size={18} color={colors.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontWeight: '700' }} numberOfLines={1}>
                    {s.title}
                  </Text>
                  {s.subtitle ? (
                    <Text style={{ color: colors.textMuted, fontSize: 12 }} numberOfLines={1}>
                      {s.subtitle}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            ))}
          </View>
        ) : null}

        <View style={styles.rowBetween}>
          <SectionLabel>Pin · tap or drag to adjust</SectionLabel>
          <Pressable onPress={useGps} hitSlop={8} style={styles.inline}>
            <Ionicons name="locate" size={16} color={colors.primary} />
            <Text style={{ color: colors.primary, fontWeight: '700' }}>{locating ? 'Locating…' : 'Use GPS'}</Text>
          </Pressable>
        </View>
        <View style={[styles.mapBox, { borderColor: colors.border }]}>
          <LeafletMap
            ref={mapRef}
            initialCenter={coords}
            initialZoom={16}
            pin={coords}
            onMapPress={(c) => setPinLocation(c)}
            onPinMove={(c) => setPinLocation(c)}
          />
        </View>
        {coords ? (
          <Text style={[styles.small, { color: colors.textMuted }]}>
            {coords.latitude.toFixed(5)}, {coords.longitude.toFixed(5)}
            {draft.coords ? ' · placed manually' : ' · following GPS'}
          </Text>
        ) : null}

        <SectionLabel>Reporting as</SectionLabel>
        <Card style={{ gap: 4 }}>
          <Text style={{ color: colors.text, fontWeight: '800', fontSize: 15 }}>{profile?.name}</Text>
          <Text style={{ color: colors.textMuted }}>
            {profile ? formatInternational(profile.phone) : ''} · {profile?.email}
          </Text>
          <Text style={[styles.small, { color: colors.textMuted, marginTop: 4 }]}>
            Your name and phone number are shown on the public map so rescuers can reach you. Only you can mark this
            report resolved, with your fingerprint or Security PIN.
          </Text>
        </Card>

        <Button title="Submit help request" icon="send" variant="danger" onPress={submit} loading={submitting} />
        <View style={styles.rowBetween}>
          <Text style={[styles.small, { color: colors.textMuted }]}>
            {savedAt ? `Draft saved ${timeAgo(savedAt)}` : 'Drafts save automatically'}
          </Text>
          <Pressable onPress={resetForm} hitSlop={8}>
            <Text style={{ color: colors.textMuted, fontWeight: '700' }}>Clear form</Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14, paddingBottom: 48 },
  h2: { fontSize: 16, fontWeight: '800' },
  sevRow: { flexDirection: 'row', gap: 8 },
  sev: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 12, borderRadius: 16, borderWidth: 2 },
  sevText: { fontWeight: '800', fontSize: 13 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  mapBox: { height: 220, borderRadius: 16, overflow: 'hidden', borderWidth: 1 },
  small: { fontSize: 12 },
  suggestBox: { borderWidth: 1, borderRadius: 14, overflow: 'hidden', marginTop: -6 },
  suggestRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 11 },
  outboxRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
