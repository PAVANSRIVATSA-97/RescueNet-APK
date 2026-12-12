import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useApp } from '@/context/AppContext';
import { isOwnPin, useOwner } from '@/context/OwnerContext';
import * as api from '@/lib/api';
import { incidentRoute } from '@/lib/routes';
import type { Incident } from '@/lib/types';
import { authenticate, biometricLabel, getBiometricSupport, type BiometricSupport } from '@/lib/biometrics';
import { useTheme } from '@/theme/ThemeContext';
import { Button } from './ui';

type Phase = 'ask' | 'checking' | 'biometric' | 'pin' | 'working' | 'done';

interface Props {
  incidentId: string;
  onClose: () => void;
  /** From the "Are You Safe?" notification: ask "I'm safe" / "I still need help" before any check. */
  ask?: boolean;
  /** Helper's name from the notification, shown until the emergency has loaded. */
  helperName?: string;
  /** "I still need help": sends the emergency back to active and tells the helper. */
  onDecline?: (pin: Incident) => Promise<void>;
  declining?: boolean;
}

/**
 * Runs on the requester's phone only: opened from the "Are You Safe?" push, the
 * "Action Required" banner, or the requester's own "Cancel / Self-resolve".
 * Biometrics first (when enabled), with the Security PIN as the fallback. Only
 * after one of them passes is PATCH /api/incidents/:id/resolve called.
 */
export function SafetyVerificationModal({ incidentId, onClose, ask = false, helperName: pushedHelper, onDecline, declining }: Props) {
  const { colors } = useTheme();
  const { pins, refresh, applyIncident } = useApp();
  const { profile, token, myIncidents } = useOwner();
  // Newest copy from either list (the map list refreshes every 30 s, the profile on demand).
  const pin = [...myIncidents, ...pins]
    .filter((p) => p.id === incidentId)
    .reduce<Incident | undefined>((best, p) => (!best || p.updatedAt >= best.updatedAt ? p : best), undefined);
  const notMine = !!pin && !isOwnPin(pin, profile);
  const helperName = pin?.resolutionRequestedBy?.name ?? pin?.resolvedByHelper?.name ?? pushedHelper;
  const [phase, setPhase] = useState<Phase>(ask ? 'ask' : 'checking');
  const [support, setSupport] = useState<BiometricSupport | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  const finish = useCallback(
    async (proof: Parameters<typeof api.resolveIncident>[2]) => {
      if (!token) return;
      setPhase('working');
      setError(null);
      try {
        applyIncident(await api.resolveIncident(incidentId, token, proof));
        refresh();
        setPhase('done');
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setPhase(proof.verificationMethod === 'pin' ? 'pin' : 'biometric');
      }
    },
    [incidentId, token, refresh, applyIncident],
  );

  const runBiometric = useCallback(async () => {
    setError(null);
    const result = await authenticate('Confirm you are safe', 'Use Security PIN');
    if (result.success) return finish({ verificationMethod: 'biometric' });
    if (result.error === 'user_cancel' || result.error === 'user_fallback' || result.error === 'lockout') {
      if (result.error === 'lockout') setError('Too many attempts. Use your Security PIN.');
      setPhase('pin');
    } else if (result.error !== 'app_cancel' && result.error !== 'system_cancel') {
      setError('Not recognized. Try again or use your Security PIN.');
    }
  }, [finish]);

  // Decide the first step once: biometrics if the owner enabled them and the phone supports it.
  // In ask mode this waits until the requester taps "Yes, I'm safe".
  useEffect(() => {
    if (phase !== 'checking' || started.current || notMine) return;
    started.current = true;
    getBiometricSupport().then((s) => {
      setSupport(s);
      if (profile?.biometricsEnabled && s.available) {
        setPhase('biometric');
        // Give the app a moment to come to the foreground after the notification tap.
        setTimeout(runBiometric, 450);
      } else {
        setPhase('pin');
      }
    });
  }, [phase, profile?.biometricsEnabled, runBiometric, notMine]);

  // Known up front so the question screen can say which check "Yes, I'm safe" will ask for.
  useEffect(() => {
    getBiometricSupport().then(setSupport);
  }, []);

  const stillNeedHelp = async () => {
    if (!pin || !onDecline) return;
    await onDecline(pin); // shows its own toast; on failure the emergency stays as it was
    onClose();
  };

  const viewDetails = () => {
    onClose();
    router.push(incidentRoute(incidentId));
  };

  const submitPin = async () => {
    if (!token || !/^\d{4,6}$/.test(code)) return setError('Enter your 4 to 6 digit Security PIN.');
    setPhase('working');
    setError(null);
    try {
      const pinVerificationToken = await api.verifyPin(token, code, incidentId);
      await finish({ verificationMethod: 'pin', pinVerificationToken });
    } catch (e) {
      setCode('');
      setError(e instanceof Error ? e.message : String(e));
      setPhase('pin');
    }
  };

  const bioName = support ? biometricLabel(support.kind) : 'Biometrics';
  const canUseBio = !!profile?.biometricsEnabled && !!support?.available;
  const title = pin?.title ?? 'your incident';

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {notMine ? (
            <>
              <MaterialCommunityIcons name="account-lock" size={52} color={colors.textMuted} style={styles.center} />
              <Text style={[styles.title, { color: colors.text }]}>Not your emergency</Text>
              <Text style={[styles.body, { color: colors.textMuted }]}>
                Only {pin?.creatorSnapshot.name ?? 'the person who reported it'} can confirm “{title}” is resolved.
              </Text>
              <Button title="Close" variant="ghost" onPress={onClose} />
            </>
          ) : phase === 'done' ? (
            <>
              <MaterialCommunityIcons name="check-circle" size={64} color={colors.success} style={styles.center} />
              <Text style={[styles.title, { color: colors.text }]}>Marked resolved</Text>
              <Text style={[styles.body, { color: colors.textMuted }]}>
                Glad you are safe. “{title}” is off the map and kept in Profile → Requests made
                {helperName ? `, with ${helperName} as your helper` : ''}.
              </Text>
              <Button title="Done" variant="success" onPress={onClose} />
            </>
          ) : phase === 'ask' ? (
            !pin ? (
              <>
                <ActivityIndicator size="large" color={colors.primary} style={{ marginVertical: 12 }} />
                <Text style={[styles.title, { color: colors.text }]}>Are you safe?</Text>
                <Text style={[styles.body, { color: colors.textMuted }]}>
                  {pushedHelper ? `${pushedHelper} marked your emergency as resolved. ` : ''}Opening it…
                </Text>
                <Pressable onPress={onClose} hitSlop={10} style={styles.center}>
                  <Text style={{ color: colors.textMuted, fontWeight: '700' }}>Not now</Text>
                </Pressable>
              </>
            ) : pin.status === 'resolved' ? (
              <>
                <MaterialCommunityIcons name="check-circle" size={64} color={colors.success} style={styles.center} />
                <Text style={[styles.title, { color: colors.text }]}>Already resolved</Text>
                <Text style={[styles.body, { color: colors.textMuted }]}>“{title}” is already marked resolved. You’re all set.</Text>
                <Button title="View details" icon="document-text-outline" variant="ghost" onPress={viewDetails} />
                <Button title="Done" variant="success" onPress={onClose} />
              </>
            ) : pin.status === 'active' ? (
              <>
                <MaterialCommunityIcons name="alarm-light" size={52} color={colors.danger} style={styles.center} />
                <Text style={[styles.title, { color: colors.text }]}>Still active</Text>
                <Text style={[styles.body, { color: colors.textMuted }]}>
                  “{title}” is active and helpers can still see it. Nothing needs confirming right now.
                </Text>
                <Button title="View details" icon="document-text-outline" variant="ghost" onPress={viewDetails} />
                <Button title="Close" variant="ghost" onPress={onClose} />
              </>
            ) : (
              <>
                <MaterialCommunityIcons name="shield-alert" size={56} color={colors.warning} style={styles.center} />
                <Text style={[styles.title, { color: colors.text }]}>Are you safe?</Text>
                <Text style={[styles.body, { color: colors.textMuted }]}>
                  {helperName ?? 'A helper'} marked “{title}” as resolved. Let them know how you are.
                </Text>
                <Button title="Yes, I'm safe" icon="shield-checkmark" variant="success" onPress={() => setPhase('checking')} disabled={declining} />
                <Button title="No, I still need help" icon="alert-circle" variant="danger" onPress={stillNeedHelp} loading={declining} />
                <Button title="View details" icon="document-text-outline" variant="ghost" onPress={viewDetails} disabled={declining} />
                <Text style={[styles.hint, { color: colors.textMuted }]}>
                  “Yes, I’m safe” asks for your {canUseBio ? bioName : 'Security PIN'} to confirm it’s really you.
                </Text>
              </>
            )
          ) : (
            <>
              <MaterialCommunityIcons name="shield-check" size={52} color={colors.primary} style={styles.center} />
              <Text style={[styles.title, { color: colors.text }]}>{helperName ? 'Are you safe?' : 'Safety & Resolution Verification'}</Text>
              <Text style={[styles.body, { color: colors.textMuted }]}>
                {helperName
                  ? `${helperName} marked “${title}” as resolved. Confirm it's you and that you are safe.`
                  : `Confirm it's you and that you are safe to mark “${title}” as resolved.`}
              </Text>

              {phase === 'checking' || phase === 'working' ? (
                <ActivityIndicator size="large" color={colors.primary} style={{ marginVertical: 16 }} />
              ) : null}

              {phase === 'biometric' ? (
                <>
                  <Button title={`Verify with ${bioName}`} icon="finger-print" onPress={runBiometric} />
                  <Button title="Use Security PIN" icon="keypad" variant="ghost" onPress={() => setPhase('pin')} />
                </>
              ) : null}

              {phase === 'pin' ? (
                <>
                  <TextInput
                    value={code}
                    onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Security PIN"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                    secureTextEntry
                    autoFocus
                    maxLength={6}
                    onSubmitEditing={submitPin}
                    style={[styles.pin, { color: colors.text, borderColor: error ? colors.danger : colors.border, backgroundColor: colors.surfaceAlt }]}
                    accessibilityLabel="Security PIN"
                  />
                  <Button title="Verify & mark resolved" icon="checkmark-done" variant="success" onPress={submitPin} disabled={code.length < 4} />
                  {canUseBio ? (
                    <Button title={`Use ${bioName} instead`} icon="finger-print" variant="ghost" onPress={() => { setPhase('biometric'); runBiometric(); }} />
                  ) : null}
                </>
              ) : null}

              {error ? <Text style={[styles.error, { color: colors.danger }]}>{error}</Text> : null}

              <Pressable onPress={onClose} hitSlop={10} style={styles.center} disabled={phase === 'working'}>
                <Text style={{ color: colors.textMuted, fontWeight: '700' }}>Not now</Text>
              </Pressable>
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 20 },
  sheet: { borderRadius: 24, borderWidth: 1, padding: 22, gap: 12 },
  center: { alignSelf: 'center' },
  title: { fontSize: 19, fontWeight: '900', textAlign: 'center' },
  body: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  pin: { borderWidth: 1, borderRadius: 14, paddingVertical: 14, fontSize: 24, letterSpacing: 10, textAlign: 'center', fontWeight: '800' },
  error: { fontSize: 13, fontWeight: '600', textAlign: 'center' },
  hint: { fontSize: 12, textAlign: 'center' },
});
