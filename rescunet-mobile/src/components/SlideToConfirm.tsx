/* eslint-disable react-hooks/refs -- Animated.Value and PanResponder are React Native's
   documented useRef pattern: they animate outside React's render cycle by design. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '@/theme/ThemeContext';

const KNOB = 52;
const PAD = 4;
const THRESHOLD = 0.85;

/**
 * Drag the knob all the way right to confirm. A tap does nothing, so pocket
 * touches can't trigger it. Screen readers get an "activate" action instead.
 */
export function SlideToConfirm({
  label,
  onComplete,
  color,
  disabled,
}: {
  label: string;
  onComplete: () => void;
  color?: string;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  const accent = color ?? colors.success;
  const x = useRef(new Animated.Value(0)).current;
  const maxRef = useRef(0);
  const [width, setWidth] = useState(0);
  const onCompleteRef = useRef(onComplete);
  const disabledRef = useRef(disabled);
  useEffect(() => {
    onCompleteRef.current = onComplete;
    disabledRef.current = disabled;
  }, [onComplete, disabled]);

  const reset = () => Animated.spring(x, { toValue: 0, useNativeDriver: false, bounciness: 6 }).start();

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !disabledRef.current,
        onMoveShouldSetPanResponder: (_, g) => !disabledRef.current && Math.abs(g.dx) > Math.abs(g.dy),
        // Keep the gesture when the card or a parent ScrollView wants it.
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderMove: (_, g) => x.setValue(Math.max(0, Math.min(g.dx, maxRef.current))),
        onPanResponderRelease: (_, g) => {
          if (maxRef.current > 0 && g.dx >= maxRef.current * THRESHOLD) {
            Animated.timing(x, { toValue: maxRef.current, duration: 120, useNativeDriver: false }).start(() => {
              onCompleteRef.current();
              setTimeout(reset, 600);
            });
          } else {
            reset();
          }
        },
        onPanResponderTerminate: reset,
      }),
    // `reset` only touches `x`, which never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [x],
  );

  const onLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    maxRef.current = Math.max(0, w - KNOB - PAD * 2);
    setWidth(w);
  };

  const max = Math.max(1, width - KNOB - PAD * 2);
  const labelOpacity = x.interpolate({ inputRange: [0, max * 0.6], outputRange: [1, 0], extrapolate: 'clamp' });
  const fillWidth = Animated.add(x, KNOB + PAD * 2);

  return (
    <View
      onLayout={onLayout}
      style={[styles.track, { backgroundColor: colors.surfaceAlt, borderColor: colors.border, opacity: disabled ? 0.5 : 1 }]}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityHint="Swipe right to confirm"
      accessibilityActions={[{ name: 'activate', label }]}
      onAccessibilityAction={(e) => e.nativeEvent.actionName === 'activate' && !disabled && onComplete()}
    >
      <Animated.View style={[styles.fill, { backgroundColor: accent, width: fillWidth, opacity: 0.18 }]} />
      <Animated.Text style={[styles.label, { color: colors.text, opacity: labelOpacity }]} numberOfLines={1}>
        {label}
      </Animated.Text>
      <Animated.View
        {...responder.panHandlers}
        style={[styles.knob, { backgroundColor: accent, transform: [{ translateX: x }] }]}
      >
        <MaterialCommunityIcons name="chevron-double-right" size={28} color="#fff" />
      </Animated.View>
    </View>
  );
}

export function SlideHint({ text }: { text: string }) {
  const { colors } = useTheme();
  return <Text style={{ color: colors.textMuted, fontSize: 12, textAlign: 'center' }}>{text}</Text>;
}

const styles = StyleSheet.create({
  track: { height: KNOB + PAD * 2, borderRadius: (KNOB + PAD * 2) / 2, borderWidth: 1, justifyContent: 'center', overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: (KNOB + PAD * 2) / 2 },
  label: { position: 'absolute', left: KNOB + PAD * 2, right: 16, textAlign: 'center', fontWeight: '800', fontSize: 15 },
  knob: {
    position: 'absolute',
    left: PAD,
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
});
