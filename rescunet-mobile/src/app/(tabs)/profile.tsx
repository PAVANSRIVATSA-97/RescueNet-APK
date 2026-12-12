import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { router } from 'expo-router';
import { MAP_ROUTE } from '@/lib/routes';
import Constants from 'expo-constants';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { ChangePinModal } from '@/components/ChangePinModal';
import { ActionRequiredBanner } from '@/components/ActionRequiredBanner';
import { Button, Card, SectionLabel } from '@/components/ui';
import { useApp } from '@/context/AppContext';
import { useOwner } from '@/context/OwnerContext';
import { useSafety } from '@/context/SafetyContext';
import { API_URL } from '@/lib/api';
import { RESOLVED_STYLE, categoryOf, severityOf } from '@/lib/categories';
import { authenticate, biometricLabel, getBiometricSupport, type BiometricSupport } from '@/lib/biometrics';
import { timeAgo } from '@/lib/geo';
import { flagOf, formatInternational } from '@/lib/phone';
import type { ThemePref } from '@/lib/storage';
import { useTheme } from '@/theme/ThemeContext';
import { useToast } from '@/components/Toast';

const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

const THEME_OPTIONS: { value: ThemePref; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { value: 'system', label: 'System', icon: 'phone-portrait-outline' },
  { value: 'light', label: 'Light', icon: 'sunny-outline' },
  { value: 'dark', label: 'Dark', icon: 'moon-outline' },
];

export default function ProfileScreen() {
  const { colors, pref, setPref } = useTheme();
  const toast = useToast();
  const { profile, myIncidents, setBiometricsEnabled, logOut } = useOwner();
  const { focusPin } = useApp();
  const { openVerification, declineResolution, busyId } = useSafety();
  const [bio, setBio] = useState<BiometricSupport | null>(null);
  const [bioBusy, setBioBusy] = useState(false);
  const [pinModal, setPinModal] = useState(false);

  useEffect(() => {
    getBiometricSupport().then(setBio);
  }, []);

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

      <SectionLabel>My emergency pins ({myIncidents.length})</SectionLabel>
      {myIncidents.length === 0 ? (
        <Text style={{ color: colors.textMuted }}>Emergencies you report from the Report tab appear here.</Text>
      ) : (
        myIncidents.map((inc) => {
          const resolved = inc.status === 'resolved';
          const pending = inc.status === 'pending_confirmation';
          const cat = categoryOf(inc.category);
          const sev = severityOf(inc.severity);
          const helper = inc.resolvedByHelper ?? inc.resolutionRequestedBy;
          return (
            <Card key={inc.id} style={{ gap: 10, borderColor: pending ? colors.warning : colors.border }}>
              <View style={styles.rowBetween}>
                <View style={[styles.catDot, { backgroundColor: resolved ? RESOLVED_STYLE.color : pending ? colors.warning : cat.color }]}>
                  <MaterialCommunityIcons name={resolved ? RESOLVED_STYLE.icon : pending ? 'timer-sand' : cat.icon} size={16} color="#fff" />
                </View>
                <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
                  {inc.title}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>{timeAgo(inc.createdAt)}</Text>
              </View>

              {resolved ? (
                <>
                  <View style={[styles.pill, { backgroundColor: RESOLVED_STYLE.color }]}>
                    <Ionicons name="shield-checkmark" size={13} color="#fff" />
                    <Text style={styles.pillText}>
                      Resolved · Verified by {inc.verificationMethod === 'biometric' ? 'Biometric' : 'PIN'}
                    </Text>
                  </View>
                  {inc.resolvedAt ? (
                    <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                      {formatDateTime(inc.resolvedAt)} · {timeAgo(inc.resolvedAt)}
                    </Text>
                  ) : null}
                  <Text style={{ color: colors.text, fontSize: 13 }}>
                    <MaterialCommunityIcons name="hand-heart" size={13} color={colors.success} />{' '}
                    {helper ? `Helped by ${helper.name}` : 'Resolved by you'}
                  </Text>
                </>
              ) : pending ? (
                <>
                  <Text style={{ color: colors.warning, fontWeight: '800', fontSize: 13 }}>
                    {helper?.name ?? 'A helper'} marked this resolved · confirm you are safe
                  </Text>
                  <View style={styles.inline}>
                    <Button
                      title="Still need help"
                      variant="ghost"
                      onPress={() => declineResolution(inc)}
                      loading={busyId === inc.id}
                      disabled={!!busyId}
                      style={{ flex: 1 }}
                    />
                    <Button title="I'm safe" icon="shield-checkmark" variant="success" onPress={() => openVerification(inc.id)} style={{ flex: 1 }} />
                  </View>
                </>
              ) : (
                <>
                  <Text style={{ color: sev.color, fontWeight: '700', fontSize: 13 }}>
                    Active · {sev.label} · {cat.label}
                    {inc.helpers.length ? ` · ${inc.helpers.length} offered help` : ''}
                  </Text>
                  <Button title="Cancel / Self-resolve" icon="close-circle-outline" variant="ghost" onPress={() => openVerification(inc.id)} />
                </>
              )}

              {resolved ? null : (
                <Button
                  title="View on map"
                  icon="map"
                  variant="ghost"
                  onPress={() => {
                    focusPin(inc.id);
                    router.navigate(MAP_ROUTE);
                  }}
                />
              )}
            </Card>
          );
        })
      )}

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
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  title: { fontSize: 15, fontWeight: '800', flex: 1 },
  pill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  pillText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  catDot: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
