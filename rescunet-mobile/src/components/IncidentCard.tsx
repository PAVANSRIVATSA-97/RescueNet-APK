import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '@/context/AppContext';
import { isOwnPin, useOwner } from '@/context/OwnerContext';
import { useSafety } from '@/context/SafetyContext';
import { RESOLVED_STYLE, categoryOf, severityOf } from '@/lib/categories';
import { HELP_RADIUS_KM, distanceKm, formatDistance, pinLatLng, timeAgo } from '@/lib/geo';
import { formatInternational } from '@/lib/phone';
import type { Incident } from '@/lib/types';
import { useTheme } from '@/theme/ThemeContext';
import { SlideHint, SlideToConfirm } from './SlideToConfirm';
import { Button } from './ui';

const METHOD_LABEL = { biometric: 'biometrics', pin: 'Security PIN' } as const;

const call = (phone: string) => Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`);

export function IncidentCard({ pin: listed, onClose }: { pin: Incident; onClose: () => void }) {
  const { colors } = useTheme();
  const { userLocation, requestLocation } = useApp();
  const { profile, myIncidents } = useOwner();
  const { openVerification, offerHelp, requestResolution, declineResolution, busyId } = useSafety();
  const mine = isOwnPin(listed, profile);
  // The requester's own copy has the helpers' phone numbers; use whichever is newer.
  const own = mine ? myIncidents.find((p) => p.id === listed.id) : undefined;
  const pin = own && own.updatedAt >= listed.updatedAt ? own : listed;

  const sev = severityOf(pin.severity);
  const cat = categoryOf(pin.category);
  const coord = pinLatLng(pin);
  const resolved = pin.status === 'resolved';
  const pending = pin.status === 'pending_confirmation';
  const km = coord && userLocation ? distanceKm(userLocation, coord) : null;
  const near = km != null && km <= HELP_RADIUS_KM;
  const busy = busyId === pin.id;
  const offered = !!profile && pin.helpers.some((h) => h.userId === profile.userId);
  const iAsked = !!profile && pin.resolutionRequestedBy?.userId === profile.userId;
  const requester = pin.creatorSnapshot.name;

  const badge = resolved
    ? { color: RESOLVED_STYLE.color, icon: RESOLVED_STYLE.icon, text: `Resolved · ${cat.label}` }
    : pending
      ? { color: colors.warning, icon: 'timer-sand' as const, text: 'Awaiting Requester Confirmation' }
      : { color: cat.color, icon: cat.icon, text: `${sev.label} · ${cat.label}` };

  const directions = () => {
    if (!coord) return;
    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${coord.latitude},${coord.longitude}`);
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: pending ? colors.warning : colors.border }]}>
      <View style={styles.header}>
        <View style={[styles.badge, { backgroundColor: badge.color }]}>
          <MaterialCommunityIcons name={badge.icon} size={14} color="#fff" />
          <Text style={styles.badgeText} numberOfLines={1}>
            {badge.text}
          </Text>
        </View>
        <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close details">
          <Ionicons name="close" size={22} color={colors.textMuted} />
        </Pressable>
      </View>

      <ScrollView style={{ maxHeight: 210 }} contentContainerStyle={{ gap: 6 }}>
        <Text style={[styles.title, { color: colors.text }]}>{pin.title}</Text>
        <Text style={[styles.meta, { color: colors.textMuted }]}>
          {[timeAgo(pin.createdAt), km != null && `${formatDistance(km)} away`, mine && 'Your report'].filter(Boolean).join(' · ')}
        </Text>
        {pin.description ? <Text style={[styles.body, { color: colors.text }]}>{pin.description}</Text> : null}
        {pin.address ? (
          <Text style={[styles.meta, { color: colors.textMuted }]}>
            <Ionicons name="location-outline" size={12} /> {pin.address}
          </Text>
        ) : null}
        <Text style={[styles.body, { color: colors.text, fontWeight: '600' }]}>
          {requester}
          {pin.creatorSnapshot.phone ? ` · ${formatInternational(pin.creatorSnapshot.phone)}` : ''}
        </Text>

        {pin.helpers.length ? (
          <View style={[styles.helpers, { backgroundColor: colors.surfaceAlt }]}>
            <Text style={[styles.meta, { color: colors.textMuted, fontWeight: '800' }]}>
              {pin.helpers.length} {pin.helpers.length === 1 ? 'person' : 'people'} offered help
            </Text>
            {pin.helpers.map((h) => (
              <View key={h.userId} style={styles.helperRow}>
                <MaterialCommunityIcons name="hand-heart" size={16} color={colors.success} />
                <Text style={[styles.body, { color: colors.text, flex: 1 }]} numberOfLines={1}>
                  {h.userId === profile?.userId ? 'You' : h.name}
                  <Text style={{ color: colors.textMuted }}> · {timeAgo(h.offeredAt)}</Text>
                </Text>
                {mine && h.phone ? (
                  <Pressable onPress={() => call(h.phone!)} hitSlop={8} accessibilityLabel={`Call ${h.name}`}>
                    <Ionicons name="call" size={18} color={colors.primary} />
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.actions}>
        {pin.creatorSnapshot.phone && !mine ? (
          <Button title="Call" icon="call" variant="ghost" onPress={() => call(pin.creatorSnapshot.phone)} style={styles.flex} />
        ) : null}
        <Button title="Directions" icon="navigate" onPress={directions} style={styles.flex} />
      </View>

      {resolved ? (
        <View style={[styles.note, { backgroundColor: colors.surfaceAlt }]}>
          <MaterialCommunityIcons name="check-circle" size={18} color={RESOLVED_STYLE.color} />
          <Text style={{ color: colors.text, fontWeight: '700', flex: 1 }}>
            Resolved{pin.resolvedAt ? ` ${timeAgo(pin.resolvedAt)}` : ''}
            {pin.verificationMethod ? ` · verified by ${METHOD_LABEL[pin.verificationMethod]}` : ''}
            {pin.resolvedByHelper ? ` · helped by ${pin.resolvedByHelper.name}` : ''}
          </Text>
        </View>
      ) : mine ? (
        pending ? (
          <View style={{ gap: 8 }}>
            <View style={[styles.note, { backgroundColor: colors.surfaceAlt }]}>
              <MaterialCommunityIcons name="shield-alert" size={18} color={colors.warning} />
              <Text style={{ color: colors.text, fontWeight: '700', flex: 1 }}>
                {pin.resolutionRequestedBy?.name ?? 'A helper'} marked this resolved. Are you safe?
              </Text>
            </View>
            <View style={styles.actions}>
              <Button title="Still need help" variant="ghost" onPress={() => declineResolution(pin)} loading={busy} disabled={!!busyId} style={styles.flex} />
              <Button title="I'm safe" icon="shield-checkmark" variant="success" onPress={() => openVerification(pin.id)} style={styles.flex} />
            </View>
          </View>
        ) : (
          <View style={{ gap: 6 }}>
            <SlideHint text="People within 10 km were alerted. When a helper marks this resolved, you'll be asked to confirm you are safe." />
            <Button title="Cancel / Self-resolve" icon="close-circle-outline" variant="ghost" onPress={() => openVerification(pin.id)} />
          </View>
        )
      ) : pending ? (
        <View style={[styles.note, { backgroundColor: colors.surfaceAlt }]}>
          <MaterialCommunityIcons name="timer-sand" size={18} color={colors.warning} />
          <Text style={{ color: colors.text, fontWeight: '700', flex: 1 }}>
            {iAsked
              ? `You marked this resolved. Waiting for ${requester} to confirm they are safe.`
              : `${pin.resolutionRequestedBy?.name ?? 'A helper'} marked this resolved. Waiting for ${requester} to confirm.`}
          </Text>
        </View>
      ) : !userLocation ? (
        <Button title="Turn on location to help" icon="locate" variant="ghost" onPress={() => requestLocation()} />
      ) : !near ? (
        <SlideHint text={`Only people within ${HELP_RADIUS_KM} km can offer help or mark this resolved.`} />
      ) : (
        <View style={{ gap: 8 }}>
          {offered ? (
            <View style={[styles.note, { backgroundColor: colors.surfaceAlt }]}>
              <MaterialCommunityIcons name="hand-heart" size={18} color={colors.success} />
              <Text style={{ color: colors.text, fontWeight: '700', flex: 1 }}>You offered help. {requester} has been told.</Text>
            </View>
          ) : (
            <Button title="Offer Help" icon="hand-left" variant="primary" onPress={() => offerHelp(pin)} loading={busy} disabled={!!busyId} />
          )}
          <SlideToConfirm label="Slide to Mark as Resolved" onComplete={() => requestResolution(pin)} disabled={!!busyId} />
          <SlideHint text={`${requester} will be asked to confirm they are safe before it is resolved.`} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 22, borderWidth: 1, padding: 16, gap: 12, elevation: 8, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, flexShrink: 1 },
  badgeText: { color: '#fff', fontWeight: '800', fontSize: 12, flexShrink: 1 },
  title: { fontSize: 18, fontWeight: '800' },
  meta: { fontSize: 12 },
  body: { fontSize: 14, lineHeight: 20 },
  helpers: { borderRadius: 12, padding: 10, gap: 6, marginTop: 2 },
  helperRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  actions: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 14 },
});
