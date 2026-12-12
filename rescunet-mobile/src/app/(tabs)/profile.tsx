import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { incidentRoute } from '@/lib/routes';
import Constants from 'expo-constants';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { ChangePinModal } from '@/components/ChangePinModal';
import { ActionRequiredBanner } from '@/components/ActionRequiredBanner';
import { Button, Card, SectionLabel } from '@/components/ui';
import { useOwner } from '@/context/OwnerContext';
import { API_URL } from '@/lib/api';
import { RESOLVED_STYLE, categoryOf, severityOf } from '@/lib/categories';
import { authenticate, biometricLabel, getBiometricSupport, type BiometricSupport } from '@/lib/biometrics';
import { timeAgo } from '@/lib/geo';
import { flagOf, formatInternational } from '@/lib/phone';
import type { ThemePref } from '@/lib/storage';
import { useTheme } from '@/theme/ThemeContext';
import { useToast } from '@/components/Toast';

const THEME_OPTIONS: { value: ThemePref; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { value: 'system', label: 'System', icon: 'phone-portrait-outline' },
  { value: 'light', label: 'Light', icon: 'sunny-outline' },
  { value: 'dark', label: 'Dark', icon: 'moon-outline' },
];

export default function ProfileScreen() {
  const { colors, pref, setPref } = useTheme();
  const toast = useToast();
  const { profile, myIncidents, helpedIncidents, setBiometricsEnabled, logOut, refreshProfile } = useOwner();
  const [tab, setTab] = useState<'requests' | 'helped'>('requests');
  const shown = tab === 'requests' ? myIncidents : helpedIncidents;
  const [bio, setBio] = useState<BiometricSupport | null>(null);
  const [bioBusy, setBioBusy] = useState(false);
  const [pinModal, setPinModal] = useState(false);

  useEffect(() => {
    getBiometricSupport().then(setBio);
  }, []);
  // Fresh totals and lists each time the Profile tab is opened.
  useFocusEffect(
    useCallback(() => {
      refreshProfile();
    }, [refreshProfile]),
  );

  if (!profile) return null;
  const bioName = bio ? biometricLabel(bio.kind) : 'Biometrics';
  const initials = profile.name
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  const toggleBiometrics = async (on: boolean) => {
    setBioBusy(true);
    try {
      if (on) {
        if (!bio?.available) {
          toast.show({ kind: 'info', title: 'Not available', message: 'Add a fingerprint or face in your phone’s Settings first.' });
          return;
        }
        const r = await authenticate(`Turn on ${bioName} for RescuNet`);
        if (!r.success) return;
      }
      await setBiometricsEnabled(on);
    } catch (e) {
      toast.show({ kind: 'error', title: 'Could not update', message: e instanceof Error ? e.message : String(e) });
    } finally {
      setBioBusy(false);
    }
  };

  const confirmLogOut = () =>
    Alert.alert(
      'Log out?',
      `You can sign in again any time with ${profile?.email ?? 'your email'} and your Security PIN. Your emergency pins and history stay saved.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Log out', style: 'destructive', onPress: () => logOut() },
      ],
    );

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <ActionRequiredBanner />

      {/* Owner */}
      <Card style={{ gap: 12 }}>
        <View style={styles.inline}>
          <View style={[styles.avatar, { backgroundColor: colors.primary }]}>
            <Text style={{ color: colors.onPrimary, fontWeight: '900', fontSize: 18 }}>{initials}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
              {profile.name}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>Owner of this device</Text>
          </View>
        </View>
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <View style={styles.inline}>
          <Ionicons name="mail-outline" size={18} color={colors.textMuted} />
          <Text style={{ color: colors.text, flex: 1 }} numberOfLines={1}>
            {profile.email}
          </Text>
          {profile.emailVerified ? (
            <View style={[styles.verified, { backgroundColor: colors.success }]}>
              <Ionicons name="checkmark-circle" size={13} color="#fff" />
              <Text style={styles.verifiedText}>Verified</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.inline}>
          <Text style={{ fontSize: 16 }}>{flagOf(profile.countryCode)}</Text>
          <Text style={{ color: colors.text }}>{formatInternational(profile.phone)}</Text>
        </View>
      </Card>

      {/* Activity: totals, then the chosen list; each card opens the full details */}
      <SectionLabel>My activity</SectionLabel>
      <View style={styles.stats}>
        {(
          [
            { key: 'requests', label: 'Requests made', icon: 'alarm-light', tint: colors.danger, list: myIncidents },
            { key: 'helped', label: 'Help offered', icon: 'hand-heart', tint: colors.success, list: helpedIncidents },
          ] as const
        ).map((s) => {
          const on = tab === s.key;
          const open = s.list.filter((i) => i.status !== 'resolved').length;
          return (
            <Pressable
              key={s.key}
              onPress={() => setTab(s.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${s.list.length} ${s.label}`}
              style={[styles.stat, { backgroundColor: colors.surface, borderColor: on ? s.tint : colors.border }]}
            >
              <View style={[styles.statIcon, { backgroundColor: s.tint }]}>
                <MaterialCommunityIcons name={s.icon} size={18} color="#fff" />
              </View>
              <Text style={[styles.statNum, { color: colors.text }]}>{s.list.length}</Text>
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>{s.label}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 11 }}>
                {open ? `${open} open · ` : ''}
                {s.list.length - open} resolved
              </Text>
            </Pressable>
          );
        })}
      </View>

      {shown.length === 0 ? (
        <Card style={{ alignItems: 'center', gap: 6 }}>
          <MaterialCommunityIcons name={tab === 'requests' ? 'alarm-light-outline' : 'hand-heart-outline'} size={28} color={colors.textMuted} />
          <Text style={{ color: colors.textMuted, textAlign: 'center' }}>
            {tab === 'requests'
              ? 'Emergencies you report from the Report tab appear here.'
              : 'Emergencies you offer help on appear here.'}
          </Text>
        </Card>
      ) : (
        shown.map((inc) => {
          const resolved = inc.status === 'resolved';
          const pending = inc.status === 'pending_confirmation';
          const cat = categoryOf(inc.category);
          const sev = severityOf(inc.severity);
          const helper = inc.resolvedByHelper ?? inc.resolutionRequestedBy;
          const statusColor = resolved ? RESOLVED_STYLE.color : pending ? colors.warning : sev.color;
          const sub =
            tab === 'requests'
              ? resolved
                ? helper
                  ? `Helped by ${helper.name}`
                  : 'Resolved by you'
                : pending
                  ? `${helper?.name ?? 'A helper'} marked it resolved · confirm you're safe`
                  : inc.helpers.length
                    ? `${inc.helpers.length} offered help`
                    : 'Waiting for helpers'
              : `Requested by ${inc.creatorSnapshot.name}`;
          return (
            <Pressable
              key={inc.id}
              onPress={() => router.push(incidentRoute(inc.id))}
              accessibilityRole="button"
              accessibilityHint="Opens the full details"
              style={({ pressed }) => [
                styles.row,
                { backgroundColor: colors.surface, borderColor: pending && tab === 'requests' ? colors.warning : colors.border, opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <View style={[styles.rowIcon, { backgroundColor: resolved ? RESOLVED_STYLE.color : cat.color }]}>
                <MaterialCommunityIcons name={resolved ? RESOLVED_STYLE.icon : cat.icon} size={18} color="#fff" />
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
                  {inc.title}
                </Text>
                <View style={styles.inline}>
                  <View style={[styles.miniPill, { backgroundColor: statusColor }]}>
                    <Text style={styles.miniPillText}>{resolved ? 'Resolved' : pending ? (tab === 'requests' ? 'Awaiting you' : 'Pending') : 'Active'}</Text>
                  </View>
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                    {cat.label} · {timeAgo(inc.createdAt)}
                  </Text>
                </View>
                <Text style={{ color: colors.textMuted, fontSize: 12 }} numberOfLines={1}>
                  {sub}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </Pressable>
          );
        })
      )}

      {/* Security */}
      <SectionLabel>Security</SectionLabel>
      <Card style={{ gap: 14 }}>
        <View style={styles.inline}>
          <MaterialCommunityIcons name="fingerprint" size={22} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontWeight: '700' }}>{bioName} unlock</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
              {bio && !bio.available ? 'Not set up on this phone' : 'Used first when confirming you are safe'}
            </Text>
          </View>
          <Switch
            value={profile.biometricsEnabled}
            onValueChange={toggleBiometrics}
            disabled={bioBusy || (!profile.biometricsEnabled && !bio?.available)}
            accessibilityLabel={`${bioName} unlock`}
          />
        </View>
        <Button title="Change Security PIN" icon="keypad" variant="ghost" onPress={() => setPinModal(true)} />
      </Card>

      <SectionLabel>Appearance</SectionLabel>
      <View style={[styles.segment, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
        {THEME_OPTIONS.map((o) => {
          const on = pref === o.value;
          return (
            <Pressable
              key={o.value}
              onPress={() => setPref(o.value)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={[styles.segmentItem, on && { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              <Ionicons name={o.icon} size={16} color={on ? colors.primary : colors.textMuted} />
              <Text style={{ color: on ? colors.text : colors.textMuted, fontWeight: '700' }}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>


      <SectionLabel>About</SectionLabel>
      <Card style={{ gap: 4 }}>
        <Text style={{ color: colors.text, fontWeight: '700' }}>RescuNet {Constants.expoConfig?.version ?? ''}</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>Server: {API_URL}</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>Map data © OpenStreetMap contributors · Leaflet</Text>
      </Card>

      <Button title="Log out" icon="log-out-outline" variant="danger" onPress={confirmLogOut} />

      <ChangePinModal visible={pinModal} onClose={() => setPinModal(false)} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14, paddingBottom: 48 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 18, fontWeight: '900' },
  divider: { height: StyleSheet.hairlineWidth },
  verified: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  verifiedText: { color: '#fff', fontWeight: '800', fontSize: 11 },
  segment: { flexDirection: 'row', borderRadius: 14, borderWidth: 1, padding: 4, gap: 4 },
  segmentItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  stats: { flexDirection: 'row', gap: 12 },
  stat: { flex: 1, borderWidth: 2, borderRadius: 18, padding: 14, gap: 2 },
  statIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  statNum: { fontSize: 30, fontWeight: '900', lineHeight: 34 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 16, padding: 12 },
  rowIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 15, fontWeight: '800' },
  miniPill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  miniPillText: { color: '#fff', fontWeight: '800', fontSize: 11 },
});
