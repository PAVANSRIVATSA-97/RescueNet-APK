import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import type { CountryCode } from 'libphonenumber-js/max';
import { CountryPicker } from '@/components/CountryPicker';
import { ForgotPinFlow } from '@/components/ForgotPinFlow';
import { Button, Card, Field, SectionLabel } from '@/components/ui';
import { useOwner } from '@/context/OwnerContext';
import * as api from '@/lib/api';
import { authenticate, biometricLabel, getBiometricSupport, type BiometricSupport } from '@/lib/biometrics';
import { DEFAULT_COUNTRY, checkPhone, countryOf, exampleFor, flagOf, formatAsYouType } from '@/lib/phone';
import type { OwnerProfile } from '@/lib/types';
import { EMAIL_RE } from '@/lib/validation';
import { useTheme } from '@/theme/ThemeContext';
import { useToast } from '@/components/Toast';

const CODE_LENGTH = 6;
const PIN_RE = /^\d{4,6}$/;

type Mode = 'create' | 'signin' | 'reset';

export default function OnboardingScreen() {
  const { colors } = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { completeOnboarding, lastEmail } = useOwner();
  // After a log out, start on "Sign in" with that email; "Create a profile" stays one tap away.
  const [mode, setMode] = useState<Mode>(lastEmail ? 'signin' : 'create');
  /** Set when the email typed in "Create" already has a profile: offers "Sign in instead". */
  const [emailTaken, setEmailTaken] = useState(false);

  // Sign in
  const [signInEmail, setSignInEmail] = useState(lastEmail ?? '');
  const [signInPin, setSignInPin] = useState('');
  const [signInError, setSignInError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [name, setName] = useState('');

  // Email + OTP
  const [email, setEmail] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [cooldownEnd, setCooldownEnd] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [code, setCode] = useState('');
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [verified, setVerified] = useState<{ email: string; token: string } | null>(null);
  const codeRef = useRef<ComponentRef<typeof TextInput>>(null);

  // Phone
  const [country, setCountry] = useState<CountryCode>(DEFAULT_COUNTRY);
  const [phone, setPhone] = useState('');
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  // PIN + biometrics
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [pinTouched, setPinTouched] = useState(false);
  const [bio, setBio] = useState<BiometricSupport | null>(null);
  const [bioOn, setBioOn] = useState(false);
  const [bioBusy, setBioBusy] = useState(false);

  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    getBiometricSupport().then(setBio);
  }, []);

  // Tick the resend countdown.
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

  const sendCode = async () => {
    const e = email.trim().toLowerCase();
    if (!EMAIL_RE.test(e)) return setEmailError('Enter a valid email address first.');
    setSending(true);
    setEmailError(null);
    setEmailTaken(false);
    try {
      const r = await api.sendEmailOtp(e);
      const end = Date.now() + r.resendInSeconds * 1000;
      setNow(Date.now());
      setCooldownEnd(end);
      setCodeSent(true);
      setCode('');
      setTimeout(() => codeRef.current?.focus(), 150);
    } catch (err) {
      setEmailError(err instanceof Error ? err.message : String(err));
      if (err instanceof api.ApiError && err.status === 409) setEmailTaken(true);
    } finally {
      setSending(false);
    }
  };

  const goSignIn = (prefill?: string) => {
    if (prefill) setSignInEmail(prefill);
    setSignInError(null);
    setMode('signin');
  };

  const signIn = async () => {
    const e = signInEmail.trim().toLowerCase();
    if (!EMAIL_RE.test(e)) return setSignInError('Enter the email address of your profile.');
    if (!PIN_RE.test(signInPin)) return setSignInError('Enter your 4 to 6 digit Security PIN.');
    setSigningIn(true);
    setSignInError(null);
    try {
      const session = await api.login(e, signInPin);
      await completeOnboarding({ profile: session.profile, token: session.ownerToken });
      toast.show({ kind: 'success', title: `Welcome back, ${session.profile.name.split(/\s+/)[0]}!`, message: 'Your profile and emergency pins are on this phone again.' });
    } catch (err) {
      setSignInPin('');
      setSignInError(err instanceof Error ? err.message : String(err));
    } finally {
      setSigningIn(false);
    }
  };

  const finishReset = async (session: { profile: OwnerProfile; ownerToken: string }) => {
    await completeOnboarding({ profile: session.profile, token: session.ownerToken });
    toast.show({
      kind: 'success',
      title: 'Security PIN reset',
      message: `Welcome back, ${session.profile.name.split(/\s+/)[0]}! Use your new PIN from now on.`,
    });
  };

  const verifyCode = async (value: string) => {
    setVerifying(true);
    setEmailError(null);
    try {
      const r = await api.verifyEmailOtp(email.trim().toLowerCase(), value);
      setVerified({ email: r.email, token: r.emailVerificationToken });
    } catch (err) {
      setCode('');
      setEmailError(err instanceof Error ? err.message : String(err));
    } finally {
      setVerifying(false);
    }
  };

  const onCodeChange = (t: string) => {
    const digits = t.replace(/\D/g, '').slice(0, CODE_LENGTH);
    setCode(digits);
    if (digits.length === CODE_LENGTH && !verifying) verifyCode(digits);
  };

  const changeEmail = () => {
    setVerified(null);
    setCodeSent(false);
    setCode('');
  };

  const onPhoneChange = (text: string) => {
    let digits = text.replace(/\D/g, '');
    // Deleting a bracket or space shouldn't leave the digits unchanged: drop the last digit instead.
    if (text.length < phone.length && digits === phone.replace(/\D/g, '')) digits = digits.slice(0, -1);
    setPhone(formatAsYouType(digits, country));
  };

  const pickCountry = (c: CountryCode) => {
    setCountry(c);
    setPhone((p) => formatAsYouType(p, c));
  };

  const setupBiometrics = async () => {
    setBioBusy(true);
    try {
      const r = await authenticate('Set up RescuNet unlock');
      if (r.success) setBioOn(true);
      else if (r.error !== 'user_cancel' && r.error !== 'system_cancel' && r.error !== 'app_cancel') {
        toast.show({ kind: 'warning', title: 'Not set up', message: 'Biometric check did not pass. Try again, or use your Security PIN only.' });
      }
    } finally {
      setBioBusy(false);
    }
  };

  const phoneCheck = checkPhone(phone, country);
  const showPhoneError = (phoneTouched || attempted) && !phoneCheck.ok;
  const pinError = !PIN_RE.test(pin) ? 'Use 4 to 6 digits.' : pin2 && pin !== pin2 ? 'The PINs do not match.' : null;
  const showPinError = (pinTouched || attempted) && (pin.length > 0 || attempted) && !!pinError;
  const confirmError = (pinTouched || attempted) && pin2.length > 0 && pin !== pin2;
  const example = exampleFor(country);
  const selected = countryOf(country);

  const submit = async () => {
    setAttempted(true);
    const problems = [
      !name.trim() && 'your full name',
      !verified && 'a verified email',
      !phoneCheck.ok && 'a valid phone number',
      (!PIN_RE.test(pin) || pin !== pin2) && 'a matching 4 to 6 digit PIN',
    ].filter(Boolean);
    if (problems.length || !verified || !phoneCheck.ok) {
      return toast.show({ kind: 'info', title: 'Almost there', message: `Please add ${problems.join(', ')}.` });
    }
    setSubmitting(true);
    try {
      const session = await api.createProfile({
        name: name.trim(),
        email: verified.email,
        emailVerificationToken: verified.token,
        phone: phoneCheck.e164,
        countryCode: country,
        pin,
        biometricsEnabled: bioOn,
      });
      await completeOnboarding({ profile: session.profile, token: session.ownerToken });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (err instanceof api.ApiError && err.status === 401) changeEmail();
      if (err instanceof api.ApiError && err.status === 409) {
        const emailTakenNow = /email/i.test(msg);
        if (emailTakenNow) setEmailTaken(true);
        toast.show({ kind: 'error', title: 'A user already exists', message: msg });
      } else {
        toast.show({ kind: 'error', title: 'Could not create profile', message: msg });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const bioName = bio ? biometricLabel(bio.kind) : 'Biometrics';

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={[styles.container, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 40 }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ gap: 6 }}>
          <MaterialCommunityIcons name={mode === 'reset' ? 'lock-reset' : 'shield-account'} size={44} color={colors.primary} />
          <Text style={[styles.h1, { color: colors.text }]}>
            {mode === 'create' ? 'Create Owner Profile' : mode === 'reset' ? 'Reset Security PIN' : 'Welcome back'}
          </Text>
          {mode === 'reset' ? null : (
            <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 20 }}>
              {mode === 'create'
                ? "This phone belongs to you. Your profile lets you report emergencies and confirm you're safe with your fingerprint or a PIN only you know."
                : 'Sign in with the email and Security PIN of your RescuNet profile. Your emergency pins and history come back to this phone.'}
            </Text>
          )}
        </View>

        <View style={[styles.segment, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
          {(['create', 'signin'] as const).map((m) => {
            const on = mode === m || (m === 'signin' && mode === 'reset');
            return (
              <Pressable
                key={m}
                onPress={() => (m === 'signin' ? goSignIn(signInEmail || email.trim()) : setMode('create'))}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                style={[styles.segmentItem, on && { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <Ionicons name={m === 'create' ? 'person-add' : 'log-in'} size={16} color={on ? colors.primary : colors.textMuted} />
                <Text style={{ color: on ? colors.text : colors.textMuted, fontWeight: '800' }}>{m === 'create' ? 'Create profile' : 'Sign in'}</Text>
              </Pressable>
            );
          })}
        </View>

        {mode === 'reset' ? (
          <ForgotPinFlow
            initialEmail={signInEmail || email.trim()}
            onDone={finishReset}
            onCancel={(e) => {
              setSignInPin('');
              goSignIn(e);
            }}
          />
        ) : mode === 'signin' ? (
          <>
            <Field
              label="Email address"
              value={signInEmail}
              onChangeText={(t) => {
                setSignInEmail(t);
                setSignInError(null);
              }}
              placeholder="you@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              textContentType="emailAddress"
            />
            <Field
              label="Security PIN"
              value={signInPin}
              onChangeText={(t) => {
                setSignInPin(t.replace(/\D/g, '').slice(0, 6));
                setSignInError(null);
              }}
              onSubmitEditing={signIn}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={6}
              placeholder="••••"
              style={signInError ? { borderColor: colors.danger } : undefined}
            />
            {signInError ? (
              <View style={[styles.errorBox, { borderColor: colors.danger }]}>
                <Ionicons name="alert-circle" size={18} color={colors.danger} />
                <Text style={[styles.error, { color: colors.danger, flex: 1 }]}>{signInError}</Text>
              </View>
            ) : null}
            <Pressable
              onPress={() => {
                setSignInError(null);
                setMode('reset');
              }}
              hitSlop={8}
              style={{ alignSelf: 'flex-end', marginTop: -4 }}
              accessibilityRole="button"
            >
              <Text style={{ color: colors.primary, fontWeight: '700' }}>Forgot PIN?</Text>
            </Pressable>
            <Button title="Sign in" icon="log-in" onPress={signIn} loading={signingIn} />
            <Text style={{ color: colors.textMuted, fontSize: 12, textAlign: 'center' }}>
              Signing in here signs your profile out of any other phone. 5 wrong PINs lock sign-in for 15 minutes.
            </Text>
            <View style={[styles.inline, { marginTop: 8 }]}>
              <View style={[styles.rule, { backgroundColor: colors.border }]} />
              <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '700' }}>NEW USER?</Text>
              <View style={[styles.rule, { backgroundColor: colors.border }]} />
            </View>
            <Button title="Create a new profile" icon="person-add" variant="ghost" onPress={() => setMode('create')} />
          </>
        ) : (
          <>

        {/* 1. Name */}
        <Field label="Full name" value={name} onChangeText={setName} autoComplete="name" textContentType="name" placeholder="Your full name" maxLength={80} />

        {/* 2. Email + OTP */}
        <View style={{ gap: 6 }}>
          <View style={styles.rowBetween}>
            <SectionLabel>Email address</SectionLabel>
            {verified ? (
              <View style={[styles.verified, { backgroundColor: colors.success }]}>
                <Ionicons name="checkmark-circle" size={14} color="#fff" />
                <Text style={styles.verifiedText}>Verified</Text>
              </View>
            ) : null}
          </View>
          <View style={styles.inline}>
            <TextInput
              value={email}
              onChangeText={(t) => {
                setEmail(t);
                setEmailError(null);
              }}
              editable={!verified}
              placeholder="you@example.com"
              placeholderTextColor={colors.textMuted}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              textContentType="emailAddress"
              style={[
                styles.input,
                { flex: 1, backgroundColor: colors.surface, borderColor: verified ? colors.success : colors.border, color: colors.text },
                verified && { opacity: 0.8 },
              ]}
            />
            {verified ? (
              <Pressable onPress={changeEmail} style={[styles.sendBtn, { borderColor: colors.border }]} hitSlop={6}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>Change</Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={sendCode}
                disabled={sending || cooldown > 0}
                style={[styles.sendBtn, { backgroundColor: colors.primary, borderColor: colors.primary, opacity: sending || cooldown > 0 ? 0.55 : 1 }]}
                accessibilityRole="button"
              >
                {sending ? (
                  <ActivityIndicator color={colors.onPrimary} />
                ) : (
                  <Text style={{ color: colors.onPrimary, fontWeight: '800' }}>
                    {cooldown > 0 ? `Resend ${cooldown}s` : codeSent ? 'Resend' : 'Send Code'}
                  </Text>
                )}
              </Pressable>
            )}
          </View>

          {codeSent && !verified ? (
            <View style={{ gap: 6, marginTop: 6 }}>
              <Text style={{ color: colors.textMuted, fontSize: 13 }}>
                Enter the 6-digit code sent from rescunet.alerts@gmail.com (check spam too).
              </Text>
              <Pressable onPress={() => codeRef.current?.focus()} style={styles.codeRow} accessibilityLabel="Verification code">
                {Array.from({ length: CODE_LENGTH }, (_, i) => {
                  const ch = code[i];
                  const active = i === code.length && !verifying;
                  return (
                    <View
                      key={i}
                      style={[
                        styles.codeBox,
                        { backgroundColor: colors.surface, borderColor: active ? colors.primary : colors.border },
                      ]}
                    >
                      <Text style={[styles.codeChar, { color: colors.text }]}>{ch ?? ''}</Text>
                    </View>
                  );
                })}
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
              {verifying ? (
                <View style={styles.inline}>
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text style={{ color: colors.textMuted }}>Checking code…</Text>
                </View>
              ) : null}
            </View>
          ) : null}
          {emailError ? (
            <View style={[styles.errorBox, { borderColor: colors.danger }]}>
              <Ionicons name="alert-circle" size={18} color={colors.danger} />
              <Text style={[styles.error, { color: colors.danger, flex: 1 }]}>{emailError}</Text>
            </View>
          ) : null}
          {emailTaken ? (
            <Button title="Sign in instead" icon="log-in" variant="ghost" onPress={() => goSignIn(email.trim())} />
          ) : null}
        </View>

        {/* 3. Phone */}
        <View style={{ gap: 6 }}>
          <SectionLabel>Phone number</SectionLabel>
          <View style={styles.inline}>
            <Pressable
              onPress={() => setPickerOpen(true)}
              style={[styles.countryBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
              accessibilityRole="button"
              accessibilityLabel={`Country: ${selected.name}, plus ${selected.dial}. Change`}
            >
              <Text style={{ fontSize: 20 }}>{flagOf(country)}</Text>
              <Text style={{ color: colors.text, fontWeight: '800' }}>+{selected.dial}</Text>
              <Ionicons name="chevron-down" size={14} color={colors.textMuted} />
            </Pressable>
            <TextInput
              value={phone}
              onChangeText={onPhoneChange}
              onBlur={() => setPhoneTouched(true)}
              placeholder={example || 'Phone number'}
              placeholderTextColor={colors.textMuted}
              keyboardType="phone-pad"
              autoComplete="tel"
              textContentType="telephoneNumber"
              style={[
                styles.input,
                {
                  flex: 1,
                  backgroundColor: colors.surface,
                  color: colors.text,
                  borderColor: showPhoneError ? colors.danger : phoneCheck.ok ? colors.success : colors.border,
                },
              ]}
            />
          </View>
          {showPhoneError && !phoneCheck.ok ? (
            <Text style={[styles.error, { color: colors.danger }]}>{phoneCheck.error}</Text>
          ) : (
            <Text style={{ color: phoneCheck.ok ? colors.success : colors.textMuted, fontSize: 12 }}>
              {phoneCheck.ok ? `✓ Valid ${selected.name} number` : `${selected.name} format: ${example ? `${example}` : `+${selected.dial} …`}`}
            </Text>
          )}
        </View>

        {/* 4. PIN + biometrics */}
        <Card style={{ gap: 12 }}>
          <View style={styles.inline}>
            <MaterialCommunityIcons name="lock" size={20} color={colors.primary} />
            <Text style={[styles.h2, { color: colors.text }]}>Owner Security PIN</Text>
          </View>
          <Text style={{ color: colors.textMuted, fontSize: 13 }}>
            4 to 6 digits that only you know. It confirms it&apos;s really you before an emergency is marked resolved.
          </Text>
          <Field
            label="Security PIN"
            value={pin}
            onChangeText={(t) => setPin(t.replace(/\D/g, '').slice(0, 6))}
            onBlur={() => setPinTouched(true)}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={6}
            placeholder="••••"
            style={showPinError ? { borderColor: colors.danger } : undefined}
          />
          <Field
            label="Confirm PIN"
            value={pin2}
            onChangeText={(t) => setPin2(t.replace(/\D/g, '').slice(0, 6))}
            onBlur={() => setPinTouched(true)}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={6}
            placeholder="••••"
            style={confirmError ? { borderColor: colors.danger } : undefined}
          />
          {showPinError || confirmError ? (
            <Text style={[styles.error, { color: colors.danger }]}>{pinError ?? 'The PINs do not match.'}</Text>
          ) : null}

          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          <View style={styles.inline}>
            <MaterialCommunityIcons name="fingerprint" size={22} color={colors.primary} />
            <Text style={[styles.h2, { color: colors.text, flex: 1 }]}>Fingerprint / Face Unlock</Text>
            {bioOn ? <Switch value onValueChange={() => setBioOn(false)} accessibilityLabel="Biometric unlock" /> : null}
          </View>
          {!bio ? (
            <ActivityIndicator color={colors.primary} />
          ) : bioOn ? (
            <Text style={{ color: colors.success, fontWeight: '700' }}>✓ {bioName} unlock is set up</Text>
          ) : bio.available ? (
            <Button title="Set Up Fingerprint / Face Unlock" icon="finger-print" variant="ghost" onPress={setupBiometrics} loading={bioBusy} />
          ) : (
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>
              {bio.hasHardware
                ? 'Add a fingerprint or face in your phone’s Settings first, then turn this on later in Profile.'
                : 'This phone has no fingerprint or face sensor. Your Security PIN will be used instead.'}
            </Text>
          )}
        </Card>

        <Button title="Create profile" icon="shield-checkmark" onPress={submit} loading={submitting} />
        <Text style={{ color: colors.textMuted, fontSize: 12, textAlign: 'center' }}>
          Your name and phone are shown on reports you make so rescuers can reach you. Your PIN is stored only as a
          secure hash.
        </Text>
          </>
        )}
      </ScrollView>

      <CountryPicker visible={pickerOpen} selected={country} onSelect={(c) => pickCountry(c.code)} onClose={() => setPickerOpen(false)} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: 20, gap: 18 },
  h1: { fontSize: 26, fontWeight: '900' },
  h2: { fontSize: 16, fontWeight: '800' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rule: { flex: 1, height: StyleSheet.hairlineWidth },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  sendBtn: { minWidth: 104, height: 48, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  verified: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999 },
  verifiedText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  codeRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  codeBox: { flex: 1, height: 54, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  codeChar: { fontSize: 24, fontWeight: '800' },
  hiddenInput: { position: 'absolute', width: 1, height: 1, opacity: 0 },
  countryBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 48, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1 },
  error: { fontSize: 13, fontWeight: '600' },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 12, padding: 10 },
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
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 2 },
});
