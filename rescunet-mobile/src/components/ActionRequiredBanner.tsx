import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafety } from '@/context/SafetyContext';
import { timeAgo } from '@/lib/geo';
import { useTheme } from '@/theme/ThemeContext';
import { Button } from './ui';

/**
 * Shown to the requester while a helper is waiting for them to confirm they are
 * safe, so they can answer even if they missed or cleared the push notification.
 */
export function ActionRequiredBanner({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  const { pendingMine, openVerification, declineResolution, busyId } = useSafety();
  const pin = pendingMine[0];
  if (!pin) return null;
  const helper = pin.resolutionRequestedBy;
  const more = pendingMine.length - 1;

  return (
    <View
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.warning }, style]}
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
    >
      <View style={[styles.stripe, { backgroundColor: colors.warning }]} />
      <View style={styles.head}>
        <View style={[styles.icon, { backgroundColor: colors.warning }]}>
          <MaterialCommunityIcons name="shield-alert" size={20} color="#fff" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.kicker, { color: colors.warning }]}>ACTION REQUIRED</Text>
          <Text style={[styles.title, { color: colors.text }]}>Confirm You Are Safe</Text>
        </View>
      </View>
      <Text style={[styles.body, { color: colors.textMuted }]}>
        {helper ? `${helper.name} marked ` : 'A helper marked '}“{pin.title}” as resolved
        {helper ? ` ${timeAgo(helper.requestedAt)}` : ''}.{more > 0 ? ` ${more} more waiting.` : ''}
      </Text>
      <View style={styles.row}>
        <Button
          title="Still need help"
          variant="ghost"
          onPress={() => declineResolution(pin)}
          loading={busyId === pin.id}
          disabled={!!busyId}
          style={styles.flex}
        />
        <Button title="I'm safe" icon="shield-checkmark" variant="success" onPress={() => openVerification(pin.id)} style={styles.flex} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    borderWidth: 1.5,
    padding: 14,
    paddingLeft: 18,
    gap: 10,
    overflow: 'hidden',
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  stripe: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 5 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  kicker: { fontSize: 11, fontWeight: '900', letterSpacing: 1 },
  title: { fontSize: 16, fontWeight: '900' },
  body: { fontSize: 13, lineHeight: 18 },
  row: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
});
