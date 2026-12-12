import { useMemo } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Button, Card, SectionLabel } from '@/components/ui';
import { useApp } from '@/context/AppContext';
import { isOwnPin, useOwner } from '@/context/OwnerContext';
import { useSafety } from '@/context/SafetyContext';
import { RESOLVED_STYLE, categoryOf, severityOf } from '@/lib/categories';
import { pinLatLng, timeAgo } from '@/lib/geo';
import { formatInternational } from '@/lib/phone';
import { MAP_ROUTE } from '@/lib/routes';
import type { Incident } from '@/lib/types';
import { useTheme } from '@/theme/ThemeContext';

const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const call = (phone: string) => Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`);

interface TimelineEvent {
  at: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  color: string;
  title: string;
  detail?: string;
}

/** Everything about one emergency: what happened, who asked, who helped, and how it ended. */
export default function IncidentDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { profile, myIncidents, helpedIncidents } = useOwner();
  const { pins, focusPin } = useApp();
  const { openVerification, declineResolution, busyId } = useSafety();

  // The newest copy from any list (the map refreshes every 30 s, the profile on open).
  const inc = useMemo(() => {
    let best: Incident | null = null;
    for (const p of [...myIncidents, ...helpedIncidents, ...pins]) {
      if (p.id === id && (!best || p.updatedAt >= best.updatedAt)) best = p;
    }
    return best;
  }, [id, myIncidents, helpedIncidents, pins]);

  if (!inc || !profile) {
    return (
      <View style={[styles.empty, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ title: 'Emergency details' }} />
        <MaterialCommunityIcons name="file-question-outline" size={42} color={colors.textMuted} />
        <Text style={{ color: colors.textMuted }}>This emergency is no longer available.</Text>
      </View>
    );
  }

  const mine = isOwnPin(inc, profile);
  const resolved = inc.status === 'resolved';
  const pending = inc.status === 'pending_confirmation';
  const cat = categoryOf(inc.category);
  const sev = severityOf(inc.severity);
  const coord = pinLatLng(inc);
  const statusColor = resolved ? RESOLVED_STYLE.color : pending ? colors.warning : colors.danger;
  const statusLabel = resolved ? 'Resolved' : pending ? 'Awaiting confirmation' : 'Active';
  const resolver = inc.resolvedByHelper ?? inc.resolutionRequestedBy;
  const myHelp = inc.helpers.find((h) => h.userId === profile.userId);

  const timeline: TimelineEvent[] = [
    { at: inc.createdAt, icon: 'alarm-light' as const, color: sev.color, title: `${mine ? 'You' : inc.creatorSnapshot.name} asked for help`, detail: `${sev.label} · ${cat.label}` },
    ...inc.helpers.map<TimelineEvent>((h) => ({
      at: h.offeredAt,
      icon: 'hand-heart',
      color: colors.primary,
      title: `${h.userId === profile.userId ? 'You' : h.name} offered help`,
    })),
    ...(inc.resolutionRequestedBy && !resolved
      ? [{ at: inc.resolutionRequestedBy.requestedAt, icon: 'timer-sand' as const, color: colors.warning, title: `${inc.resolutionRequestedBy.userId === profile.userId ? 'You' : inc.resolutionRequestedBy.name} marked it resolved`, detail: 'Waiting for the requester to confirm they are safe' }]
      : []),
    ...(resolved && inc.resolvedByHelper
      ? [{ at: inc.resolvedByHelper.requestedAt, icon: 'timer-sand' as const, color: colors.warning, title: `${inc.resolvedByHelper.userId === profile.userId ? 'You' : inc.resolvedByHelper.name} marked it resolved` }]
      : []),
    ...(resolved && inc.resolvedAt
      ? [{ at: inc.resolvedAt, icon: 'shield-check' as const, color: RESOLVED_STYLE.color, title: `${mine ? 'You' : inc.creatorSnapshot.name} confirmed safe`, detail: `Verified by ${inc.verificationMethod === 'biometric' ? 'biometrics' : 'Security PIN'}` }]
      : []),
  ].sort((a, b) => a.at.localeCompare(b.at));

  const showOnMap = () => {
    focusPin(inc.id);
    router.navigate(MAP_ROUTE);
  };

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={[styles.container, { paddingBottom: insets.bottom + 32 }]}>
      <Stack.Screen options={{ title: mine ? 'My request' : 'Help offered' }} />

      {/* Summary */}
      <Card style={{ gap: 12, borderColor: statusColor }}>
        <View style={styles.inline}>
          <View style={[styles.bigIcon, { backgroundColor: cat.color }]}>
            <MaterialCommunityIcons name={cat.icon} size={26} color="#fff" />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.title, { color: colors.text }]}>{inc.title}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
              {formatDateTime(inc.createdAt)} · {timeAgo(inc.createdAt)}
            </Text>
          </View>
        </View>
        <View style={styles.chips}>
          <View style={[styles.chip, { backgroundColor: statusColor }]}>
            <Ionicons name={resolved ? 'shield-checkmark' : pending ? 'hourglass' : 'alert-circle'} size={13} color="#fff" />
            <Text style={styles.chipText}>{statusLabel}</Text>
          </View>
          <View style={[styles.chip, { backgroundColor: sev.color }]}>
            <Text style={styles.chipText}>{sev.label}</Text>
          </View>
          <View style={[styles.chip, { backgroundColor: colors.surfaceAlt, borderColor: colors.border, borderWidth: 1 }]}>
            <Text style={[styles.chipText, { color: colors.text }]}>{cat.label}</Text>
          </View>
          <View style={[styles.chip, { backgroundColor: colors.surfaceAlt, borderColor: colors.border, borderWidth: 1 }]}>
            <Ionicons name={mine ? 'person' : 'hand-left'} size={12} color={colors.text} />
            <Text style={[styles.chipText, { color: colors.text }]}>{mine ? 'You requested' : 'You helped'}</Text>
          </View>
        </View>
        <Text style={{ color: inc.description ? colors.text : colors.textMuted, fontSize: 14, lineHeight: 20 }}>
          {inc.description || 'No details were added.'}
        </Text>
      </Card>

      {/* Actions */}
      {mine && pending ? (
        <Card style={{ gap: 10, borderColor: colors.warning }}>
          <Text style={{ color: colors.warning, fontWeight: '800' }}>
            {resolver?.name ?? 'A helper'} marked this resolved. Are you safe?
          </Text>
          <View style={styles.inline}>
            <Button title="Still need help" variant="ghost" onPress={() => declineResolution(inc)} loading={busyId === inc.id} disabled={!!busyId} style={{ flex: 1 }} />
            <Button title="I'm safe" icon="shield-checkmark" variant="success" onPress={() => openVerification(inc.id)} style={{ flex: 1 }} />
          </View>
        </Card>
      ) : null}
      {mine && inc.status === 'active' ? (
        <Button title="Cancel / Self-resolve" icon="close-circle-outline" variant="ghost" onPress={() => openVerification(inc.id)} />
      ) : null}

      {/* Location */}
      <SectionLabel>Location</SectionLabel>
      <Card style={{ gap: 10 }}>
        <View style={styles.inline}>
          <Ionicons name="location" size={18} color={colors.danger} />
          <Text style={{ color: colors.text, flex: 1 }}>{inc.address || 'No address given'}</Text>
        </View>
        {coord ? (
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>
            {coord.latitude.toFixed(5)}, {coord.longitude.toFixed(5)}
          </Text>
        ) : null}
        <View style={styles.inline}>
          {resolved ? null : <Button title="View on map" icon="map" variant="ghost" onPress={showOnMap} style={{ flex: 1 }} />}
          {coord ? (
            <Button
              title="Directions"
              icon="navigate"
              variant="ghost"
              onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${coord.latitude},${coord.longitude}`)}
              style={{ flex: 1 }}
            />
          ) : null}
        </View>
      </Card>

      {/* People */}
      <SectionLabel>Requester</SectionLabel>
      <PersonRow
        name={mine ? `${inc.creatorSnapshot.name} (you)` : inc.creatorSnapshot.name}
        sub={[inc.creatorSnapshot.phone && formatInternational(inc.creatorSnapshot.phone), inc.creatorSnapshot.email].filter(Boolean).join(' · ')}
        phone={mine ? undefined : inc.creatorSnapshot.phone}
        icon="account-alert"
        tint={colors.danger}
      />

      <SectionLabel>Helpers ({inc.helpers.length})</SectionLabel>
      {inc.helpers.length === 0 ? (
        <Text style={{ color: colors.textMuted }}>Nobody has offered help yet.</Text>
      ) : (
        inc.helpers.map((h) => {
          const isMe = h.userId === profile.userId;
          const closedIt = resolver?.userId === h.userId;
          return (
            <PersonRow
              key={h.userId}
              name={isMe ? `${h.name} (you)` : h.name}
              sub={[`Offered help ${timeAgo(h.offeredAt)}`, closedIt ? (resolved ? 'resolved it' : 'marked it resolved') : null, h.phone ? formatInternational(h.phone) : null]
                .filter(Boolean)
                .join(' · ')}
              phone={isMe ? undefined : h.phone}
              icon={closedIt ? 'hand-heart' : 'hand-back-right'}
              tint={closedIt ? RESOLVED_STYLE.color : colors.primary}
            />
          );
        })
      )}

      {/* Timeline */}
      <SectionLabel>Timeline</SectionLabel>
      <Card style={{ gap: 0 }}>
        {timeline.map((e, i) => (
          <View key={`${e.at}-${i}`} style={styles.event}>
            <View style={styles.rail}>
              <View style={[styles.eventDot, { backgroundColor: e.color }]}>
                <MaterialCommunityIcons name={e.icon} size={14} color="#fff" />
              </View>
              {i < timeline.length - 1 ? <View style={[styles.line, { backgroundColor: colors.border }]} /> : null}
            </View>
            <View style={{ flex: 1, paddingBottom: i < timeline.length - 1 ? 16 : 0 }}>
              <Text style={{ color: colors.text, fontWeight: '700' }}>{e.title}</Text>
              {e.detail ? <Text style={{ color: colors.textMuted, fontSize: 12 }}>{e.detail}</Text> : null}
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>{formatDateTime(e.at)}</Text>
            </View>
          </View>
        ))}
        {!resolved ? (
          <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 12 }}>
            {pending ? 'Waiting for the requester to confirm they are safe.' : 'Still active.'}
          </Text>
        ) : null}
      </Card>

      {!mine && myHelp ? (
        <Text style={{ color: colors.textMuted, fontSize: 12, textAlign: 'center' }}>
          You offered help {timeAgo(myHelp.offeredAt)}. Thank you! 💚
        </Text>
      ) : null}
    </ScrollView>
  );
}

function PersonRow({
  name,
  sub,
  phone,
  icon,
  tint,
}: {
  name: string;
  sub?: string;
  phone?: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  tint: string;
}) {
  const { colors } = useTheme();
  return (
    <Card style={[styles.inline, { gap: 12 }]}>
      <View style={[styles.avatar, { backgroundColor: tint }]}>
        <MaterialCommunityIcons name={icon} size={18} color="#fff" />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontWeight: '700' }} numberOfLines={1}>
          {name}
        </Text>
        {sub ? <Text style={{ color: colors.textMuted, fontSize: 12 }}>{sub}</Text> : null}
      </View>
      {phone ? (
        <Pressable
          onPress={() => call(phone)}
          accessibilityLabel={`Call ${name}`}
          hitSlop={8}
          style={[styles.callBtn, { backgroundColor: colors.success }]}
        >
          <Ionicons name="call" size={18} color="#fff" />
        </Pressable>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  bigIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 19, fontWeight: '900' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  chipText: { color: '#fff', fontWeight: '800', fontSize: 11 },
  avatar: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  callBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  event: { flexDirection: 'row', gap: 12 },
  rail: { alignItems: 'center', width: 26 },
  eventDot: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  line: { width: 2, flex: 1, marginTop: 2 },
});
