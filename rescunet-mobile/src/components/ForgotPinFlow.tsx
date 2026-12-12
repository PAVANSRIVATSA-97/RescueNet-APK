import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button, Field } from '@/components/ui';
import * as api from '@/lib/api';
import type { OwnerProfile } from '@/lib/types';
import { EMAIL_RE } from '@/lib/validation';
import { useTheme } from '@/theme/ThemeContext';

const CODE_LENGTH = 6;
const PIN_RE = /^\d{4,6}$/;

type Step = 'email' | 'code' | 'pin';

interface Props {
  initialEmail: string;
  /** Called with the new session once the PIN is reset (the user is then signed in). */
  onDone: (session: { profile: OwnerProfile; ownerToken: string }) => Promise<void>;
  onCancel: (email: string) => void;
}

/**
 * "Forgot PIN": 1) the profile's email gets a 6-digit code (only if a profile has that email),
 * 2) the code is checked, 3) the user picks a new PIN and is signed in.
 */
export function ForgotPinFlow({ initialEmail, onDone, onCancel }: Props) {
  const { colors } = useTheme();
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [emailToken, setEmailToken] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldownEnd, setCooldownEnd] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const codeRef = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (cooldownEnd <= Date.now()) return;
    const t = setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (n >= cooldownEnd) clearInterval(t);
    }, 1000);
    return () => clearInterval(t);
  }, [cooldownEnd]);
  const cooldown = Math.max(0, Math.ceil((cooldownEnd - now) / 1000));
  const cleanEmail = email.trim().toLowerCase();

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));

  const sendCode = async () => {
    if (!EMAIL_RE.test(cleanEmail)) return setError('Enter the email address of your profile.');
    setBusy(true);
    setError(null);
    try {
      const r = await api.sendEmailOtp(cleanEmail, 'reset');
      setNow(Date.now());
      setCooldownEnd(Date.now() + r.resendInSeconds * 1000);
      setCode('');
      setStep('code');
      setTimeout(() => codeRef.current?.focus(), 150);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value: string) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.verifyEmailOtp(cleanEmail, value);
      setEmailToken(r.emailVerificationToken);
      setStep('pin');
    } catch (e) {
      setCode('');
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const onCodeChange = (t: string) => {
    const digits = t.replace(/\D/g, '').slice(0, CODE_LENGTH);
    setCode(digits);
    setError(null);
    if (digits.length === CODE_LENGTH && !busy) verify(digits);
  };

  const pinProblem = !PIN_RE.test(pin) ? 'Use 4 to 6 digits.' : pin !== pin2 ? 'The PINs do not match.' : null;

  const save = async () => {
    if (!emailToken) return setStep('email');
    if (pinProblem) return setError(pinProblem);
    setBusy(true);
    setError(null);
    try {
      const session = await api.resetPin(cleanEmail, emailToken, pin);
      await onDone(session);
    } catch (e) {
      fail(e);
      // An expired or spent code: start again from the email step.
      if (e instanceof api.ApiError && e.status === 401) {
        setEmailToken(null);
        setStep('email');
      }
    } finally {
      setBusy(false);
    }
  };

  const steps: Step[] = ['email', 'code', 'pin'];
  const at = steps.indexOf(step);

  return (
    <View style={{ gap: 14 }}>
      {/* Progress: Email → Code → New PIN */}
      <View style={styles.progress}>
        {['Email', 'Code', 'New PIN'].map((label, i) => {
          const done = i < at;
          const on = i === at;
          const tint = done ? colors.success : on ? colors.primary : colors.border;
          return (
            <View key={label} style={styles.progressItem}>
              <View style={[styles.progressDot, { backgroundColor: done || on ? tint : 'transparent', borderColor: tint }]}>
                {done ? (
                  <Ionicons name="checkmark" size={14} color="#fff" />
                ) : (
                  <Text style={{ color: on ? '#fff' : colors.textMuted, fontWeight: '800', fontSize: 12 }}>{i + 1}</Text>
                )}
              </View>
              <Text style={{ color: on ? colors.text : colors.textMuted, fontSize: 12, fontWeight: '700' }}>{label}</Text>
            </View>
          );
        })}
      </View>

      {step === 'email' ? (
        <>
          <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 20 }}>
            Enter the email of your RescuNet profile. If it is registered, we will email you a 6-digit code to reset your PIN.
          </Text>
          <Field
            label="Email address"
            value={email}
            onChangeText={(t) => {
              setEmail(t);
              setError(null);
            }}
            onSubmitEditing={sendCode}
            placeholder="you@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="emailAddress"
          />
        </>
      ) : null}

      {step === 'code' ? (
        <>
          <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 20 }}>
            Enter the 6-digit code sent to <Text style={{ color: colors.text, fontWeight: '700' }}>{cleanEmail}</Text> from
            rescunet.alerts@gmail.com (check spam too).
          </Text>
          <Pressable onPress={() => codeRef.current?.focus()} style={styles.codeRow} accessibilityLabel="Reset code">
            {Array.from({ length: CODE_LENGTH }, (_, i) => (
              <View
                key={i}
                style={[
                  styles.codeBox,
                  { backgroundColor: colors.surface, borderColor: i === code.length && !busy ? colors.primary : colors.border },
                ]}
              >
                <Text style={[styles.codeChar, { color: colors.text }]}>{code[i] ?? ''}</Text>
              </View>
            ))}
          </Pressable>
          <TextInput
            ref={codeRef}
            value={code}
            onChangeText={onCodeChange}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            maxLength={CODE_LENGTH}
            style={styles.hiddenInput}
            caretHidden
          />
          <View style={styles.rowBetween}>
            <Pressable onPress={() => setStep('email')} hitSlop={8}>
              <Text style={{ color: colors.primary, fontWeight: '700' }}>Change email</Text>
            </Pressable>
            <Pressable onPress={sendCode} disabled={busy || cooldown > 0} hitSlop={8}>
              <Text style={{ color: cooldown > 0 ? colors.textMuted : colors.primary, fontWeight: '700' }}>
                {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
              </Text>
            </Pressable>
          </View>
        </>
      ) : null}

      {step === 'pin' ? (
        <>
          <View style={[styles.okBox, { borderColor: colors.success }]}>
            <Ionicons name="checkmark-circle" size={18} color={colors.success} />
            <Text style={{ color: colors.success, fontWeight: '700', flex: 1 }}>Email verified. Choose a new Security PIN.</Text>
          </View>
          <Field
            label="New Security PIN"
            value={pin}
            onChangeText={(t) => {
              setPin(t.replace(/\D/g, '').slice(0, 6));
              setError(null);
            }}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={6}
            placeholder="4 to 6 digits"
          />
          <Field
            label="Confirm new PIN"
            value={pin2}
            onChangeText={(t) => {
              setPin2(t.replace(/\D/g, '').slice(0, 6));
              setError(null);
            }}
            onSubmitEditing={save}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={6}
            placeholder="Repeat the PIN"
          />
        </>
      ) : null}

      {busy && step === 'code' ? (
        <View style={styles.inline}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={{ color: colors.textMuted }}>Checking code…</Text>
        </View>
      ) : null}

      {error ? (
        <View style={[styles.errorBox, { borderColor: colors.danger }]}>
          <Ionicons name="alert-circle" size={18} color={colors.danger} />
          <Text style={{ color: colors.danger, fontSize: 13, fontWeight: '600', flex: 1 }}>{error}</Text>
        </View>
      ) : null}

      {step === 'email' ? <Button title="Send reset code" icon="mail" onPress={sendCode} loading={busy} /> : null}
      {step === 'pin' ? (
        <Button title="Reset PIN & sign in" icon="key" onPress={save} loading={busy} disabled={pin.length < 4 || pin2.length < 4} />
      ) : null}

      <Button title="Back to sign in" icon="arrow-back" variant="ghost" onPress={() => onCancel(cleanEmail)} disabled={busy} />
      <Text style={{ color: colors.textMuted, fontSize: 12, textAlign: 'center' }}>
        Resetting your PIN signs your profile out of any other phone.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  progress: { flexDirection: 'row', justifyContent: 'space-between' },
  progressItem: { flex: 1, alignItems: 'center', gap: 4 },
  progressDot: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  codeRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  codeBox: { flex: 1, height: 54, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  codeChar: { fontSize: 24, fontWeight: '800' },
  hiddenInput: { position: 'absolute', width: 1, height: 1, opacity: 0 },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 12, padding: 10 },
  okBox: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 12, padding: 10 },
});
