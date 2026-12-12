import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, StyleSheet, Text, View } from 'react-native';
import { useOwner } from '@/context/OwnerContext';
import * as api from '@/lib/api';
import { useTheme } from '@/theme/ThemeContext';
import { useToast } from './Toast';
import { Button, Field } from './ui';

const PIN_RE = /^\d{4,6}$/;
const digits = (t: string) => t.replace(/\D/g, '').slice(0, 6);

/** Current PIN is checked by the server first; the new one is saved only if it matches. */
export function ChangePinModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { colors } = useTheme();
  const toast = useToast();
  const { token } = useOwner();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setCurrent('');
    setNext('');
    setConfirm('');
    setError(null);
    onClose();
  };

  const submit = async () => {
    if (!PIN_RE.test(current)) return setError('Enter your current PIN.');
    if (!PIN_RE.test(next)) return setError('The new PIN must be 4 to 6 digits.');
    if (next !== confirm) return setError('The new PINs do not match.');
    if (next === current) return setError('Choose a PIN different from the current one.');
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      await api.changePin(token, current, next);
      close();
      toast.show({ kind: 'success', title: 'PIN changed', message: 'Use your new Security PIN from now on.' });
    } catch (e) {
      setCurrent('');
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const pinProps = { keyboardType: 'number-pad' as const, secureTextEntry: true, maxLength: 6, placeholder: '••••' };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.title, { color: colors.text }]}>Change Security PIN</Text>
          <Field label="Current (previous) PIN" value={current} onChangeText={(t) => setCurrent(digits(t))} autoFocus {...pinProps} />
          <Field label="New PIN" value={next} onChangeText={(t) => setNext(digits(t))} {...pinProps} />
          <Field label="Confirm new PIN" value={confirm} onChangeText={(t) => setConfirm(digits(t))} onSubmitEditing={submit} {...pinProps} />
          {error ? <Text style={{ color: colors.danger, fontWeight: '600' }}>{error}</Text> : null}
          <Button title="Update PIN" icon="lock-closed" onPress={submit} loading={busy} />
          <Button title="Cancel" variant="ghost" onPress={close} disabled={busy} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 20 },
  sheet: { borderRadius: 24, borderWidth: 1, padding: 20, gap: 12 },
  title: { fontSize: 19, fontWeight: '900' },
});
